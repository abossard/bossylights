//! The messages in the bytes of a MIDI port. A calculation.

/// The first byte of a real time message: it can come between the bytes of another message.
const REAL_TIME: u8 = 0xF8;
/// The first byte of a system message. Its data bytes belong to no channel message.
const SYSTEM: u8 = 0xF0;
const STATUS: u8 = 0x80;

/// Finds the notes, the controller changes, the program changes and the pitch bends. One read can hold a part of a message, or more
/// than one. It drops each other message.
#[derive(Default)]
pub(crate) struct Stream {
    /// The status byte of the message that comes. It stays for the next message, which can have none.
    status: Option<u8>,
    first: Option<u8>,
}

impl Stream {
    /// The message that `byte` ends.
    pub fn next(&mut self, byte: u8) -> Option<[u8; 3]> {
        match byte {
            REAL_TIME.. => None,
            STATUS.. => {
                self.status = (byte < SYSTEM).then_some(byte);
                self.first = None;
                None
            }
            _ => {
                let status = self.status?;
                // Channel pressure and program change have 1 data byte. A pressure is no control.
                match status {
                    0xC0..=0xCF => return Some([status, byte, 0]),
                    0xD0..=0xDF => return None,
                    _ => {}
                }
                let Some(first) = self.first.take() else {
                    self.first = Some(byte);
                    return None;
                };
                Some([status, first, byte])
            }
        }
    }
}
