//! Whether macOS lets this program use the audio inputs. macOS gives samples of 0 to a program that
//! it refuses, and tells no failure.

/// The answer of the operator, or of a rule of the computer.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Permission {
    /// macOS has no answer of the operator yet.
    Undetermined,
    Denied,
    #[default]
    Granted,
}

#[cfg(target_os = "macos")]
#[expect(unsafe_code, reason = "macOS has no safe call for it")]
pub fn permission() -> Permission {
    use objc2_avf_audio::{AVAudioApplication, AVAudioApplicationRecordPermission};
    // SAFETY: both calls only read, take no argument and are allowed on each thread.
    let permission = unsafe { AVAudioApplication::sharedInstance().recordPermission() };
    match permission {
        AVAudioApplicationRecordPermission::Denied => Permission::Denied,
        AVAudioApplicationRecordPermission::Granted => Permission::Granted,
        _ => Permission::Undetermined,
    }
}

/// Only macOS asks the operator.
#[cfg(not(target_os = "macos"))]
pub fn permission() -> Permission {
    Permission::Granted
}

/// Lets macOS ask the operator for the permission. It does not wait: [`permission`] has the answer.
#[cfg(target_os = "macos")]
#[expect(unsafe_code, reason = "macOS has no safe call for it")]
pub fn ask() {
    use block2::RcBlock;
    use objc2_avf_audio::AVAudioApplication;
    let answered = RcBlock::new(|_| {});
    // SAFETY: macOS keeps its own copy of the block, and the block uses nothing of this thread.
    unsafe { AVAudioApplication::requestRecordPermissionWithCompletionHandler(&answered) };
}

/// Only macOS asks the operator.
#[cfg(not(target_os = "macos"))]
pub fn ask() {}
