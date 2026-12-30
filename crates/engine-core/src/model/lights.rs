//! Checked light counts and runs, shared by the patch and the tick.

/// The numbers for lights: many more than the channels of all universes that a protocol can address.
pub const MAX_LIGHTS: u32 = 1 << 24;

/// How many lights this engine has, fixed while the engine runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Lights(u32);

impl Lights {
    /// [`MAX_LIGHTS`].
    pub const MOST: Self = Self(MAX_LIGHTS);

    /// `None` outside 1 to [`MAX_LIGHTS`].
    pub const fn new(count: u32) -> Option<Self> {
        if count >= 1 && count <= MAX_LIGHTS {
            Some(Self(count))
        } else {
            None
        }
    }

    pub const fn count(self) -> u32 {
        self.0
    }
}

/// One light of this engine, counted from 0, below its [`Lights`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LightNumber(u32);

impl LightNumber {
    /// `None` at or past `lights`.
    pub const fn new(index: u32, lights: Lights) -> Option<Self> {
        if index < lights.0 {
            Some(Self(index))
        } else {
            None
        }
    }

    pub const fn index(self) -> u32 {
        self.0
    }
}

/// Lights one after the other, from `first`. Checked against [`Lights`] when made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct LightRun {
    first: u32,
    count: u32,
}

impl LightRun {
    /// `None` when it is empty or runs past `lights`.
    pub fn new(first: LightNumber, count: u32, lights: Lights) -> Option<Self> {
        let end = first.0.checked_add(count)?;
        (count > 0 && end <= lights.0).then_some(Self {
            first: first.0,
            count,
        })
    }

    pub const fn first(self) -> LightNumber {
        LightNumber(self.first)
    }

    pub const fn count(self) -> u32 {
        self.count
    }

    /// This run and the `more` lights right after it, as one. Only for the lights of two
    /// runs that touch, so it stays in the engine's lights.
    #[must_use]
    pub const fn joined(self, more: u32) -> Self {
        Self {
            first: self.first,
            count: self.count.saturating_add(more),
        }
    }

    /// These lights of `lights`, the values by number. Fewer when `lights` is shorter.
    pub fn of<T>(self, lights: &mut [T]) -> &mut [T] {
        let first = (self.first as usize).min(lights.len());
        let end = (first + self.count as usize).min(lights.len());
        lights.get_mut(first..end).unwrap_or_default()
    }
}
