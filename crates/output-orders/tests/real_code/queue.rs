//! `rtrb` for the product code: the real queue, with a point before each use.

use super::computer::{point, saw, sends};
use real_rtrb::{PeekError, PopError};
pub use real_rtrb::{PushError, chunks};

pub struct RingBuffer<T>(real::marker::PhantomData<T>);
pub struct Producer<T>(real_rtrb::Producer<T>);
pub struct Consumer<T>(real_rtrb::Consumer<T>);

impl<T> RingBuffer<T> {
    #[expect(clippy::new_ret_no_self, reason = "as in rtrb")]
    pub fn new(most: usize) -> (Producer<T>, Consumer<T>) {
        let (producer, consumer) = real_rtrb::RingBuffer::new(most);
        (Producer(producer), Consumer(consumer))
    }
}

impl<T> Producer<T> {
    #[track_caller]
    pub fn slots(&self) -> usize {
        self.0.slots()
    }
    #[track_caller]
    pub fn write_chunk_uninit(
        &mut self,
        count: usize,
    ) -> Result<chunks::WriteChunkUninit<'_, T>, chunks::ChunkError> {
        point();
        self.0.write_chunk_uninit(count)
    }
    #[track_caller]
    pub fn push(&mut self, item: T) -> Result<(), PushError<T>> {
        point();
        sends();
        self.0.push(item)
    }
    #[track_caller]
    pub fn is_full(&self) -> bool {
        point();
        self.0.is_full()
    }
    #[track_caller]
    pub fn is_abandoned(&self) -> bool {
        point();
        self.0.is_abandoned()
    }
}

impl<T> Consumer<T> {
    #[track_caller]
    pub fn pop(&mut self) -> Result<T, PopError> {
        point();
        self.0.pop()
    }
    #[track_caller]
    pub fn peek(&self) -> Result<&T, PeekError> {
        point();
        self.0.peek()
    }
    #[track_caller]
    pub fn slots(&self) -> usize {
        point();
        let slots = self.0.slots();
        saw(slots as u64);
        slots
    }
    #[track_caller]
    pub fn is_abandoned(&self) -> bool {
        point();
        self.0.is_abandoned()
    }
}
