//! The JSON that a flat OS2L message needs (RFC 8259), read one byte at a time.
//!
//! `Scan` follows the grammar, so it finds where an object ends in a stream.
//! It keeps no message: it keeps the key and the value of the member that is open,
//! and gives each member of the top level when its value ends.

use core::str::FromStr;

/// The most levels of nesting in one message. A deeper message is an error.
const MAX_DEPTH: u8 = 64;

/// The most bytes of a key that the scan keeps. The longest key that the decoder reads is `trigger`.
const KEY_BYTES: usize = 7;

/// The most bytes of a string or a number value that the scan keeps: the path of a song file
/// on macOS has at most 1,024 bytes. A longer value is `Value::Other`.
const VALUE_BYTES: usize = 1024;

/// What one byte is for the message.
pub(crate) enum Step {
    /// The byte is not part of a message.
    Outside,
    /// The byte opens a new message. A message that is open stops with no result.
    Start,
    /// The byte is part of the open message.
    Inside,
    /// The byte closes the open message. The message is valid JSON.
    End,
}

/// One value of the top level, as the scan gives it.
#[derive(Clone, Copy)]
pub(crate) enum Value<'a> {
    /// A string with its escapes decoded. Half of a pair of `\u` is U+FFFD.
    Str(&'a [u8]),
    /// A number, as its text in the message.
    Num(&'a str),
    Bool(bool),
    /// `null`, an object, an array, or a string or number that is longer than `VALUE_BYTES`.
    Other,
}

impl<'a> Value<'a> {
    /// The text of a string that is UTF-8.
    pub(crate) fn text(self) -> Option<&'a str> {
        match self {
            Value::Str(text) => core::str::from_utf8(text).ok(),
            Value::Num(_) | Value::Bool(_) | Value::Other => None,
        }
    }

    /// A number with an integer value.
    pub(crate) fn integer(self) -> Option<i64> {
        self.number().and_then(integer)
    }

    /// A finite number, as an `f32` or an `f64`.
    pub(crate) fn real<Real: FromStr + Copy + Into<f64>>(self) -> Option<Real> {
        let real: Real = self.number()?.parse().ok()?;
        real.into().is_finite().then_some(real)
    }

    /// True for `true` and for `"on"`, as VirtualDJ writes it.
    pub(crate) fn flag(self) -> Option<bool> {
        match self {
            Value::Bool(flag) => Some(flag),
            Value::Str(text) => Some(text == b"on"),
            Value::Num(_) | Value::Other => None,
        }
    }

    fn number(self) -> Option<&'a str> {
        match self {
            Value::Num(text) => Some(text),
            Value::Str(_) | Value::Bool(_) | Value::Other => None,
        }
    }
}

/// Takes each member of the top level: its key, with the escapes decoded, and its value.
pub(crate) type Member<'m> = dyn FnMut(&[u8], Value<'_>) + 'm;

/// The first bytes of a key or a value. `len` counts on past `N`, so a longer text shows.
struct Text<const N: usize> {
    bytes: [u8; N],
    len: usize,
}

impl<const N: usize> Text<N> {
    const fn new() -> Self {
        Text {
            bytes: [0; N],
            len: 0,
        }
    }

    /// Forgets the text. The bytes stay, so that a new text costs only its own bytes.
    fn clear(&mut self) {
        self.len = 0;
    }

    fn push(&mut self, byte: u8) {
        if let Some(slot) = self.bytes.get_mut(self.len) {
            *slot = byte;
        }
        self.len = self.len.saturating_add(1);
    }

    /// The text, or `None` if it is longer than `N`.
    fn get(&self) -> Option<&[u8]> {
        self.bytes.get(..self.len)
    }
}

/// The kind of a value.
#[derive(Clone, Copy)]
enum Kind {
    Str,
    Num,
    True,
    False,
    Other,
}

/// One value that stays after its bytes: its kind, and the text of a string or a number.
pub(crate) struct Kept {
    kind: Kind,
    text: Text<VALUE_BYTES>,
}

impl Kept {
    pub(crate) const fn new() -> Self {
        Kept {
            kind: Kind::Other,
            text: Text::new(),
        }
    }

    /// Starts a value of the kind `kind`, with no text.
    fn start(&mut self, kind: Kind) {
        self.kind = kind;
        self.text.clear();
    }

    pub(crate) fn keep(&mut self, value: Value<'_>) {
        let (kind, text) = match value {
            Value::Str(text) => (Kind::Str, text),
            Value::Num(text) => (Kind::Num, text.as_bytes()),
            Value::Bool(true) => (Kind::True, &[][..]),
            Value::Bool(false) => (Kind::False, &[][..]),
            Value::Other => (Kind::Other, &[][..]),
        };
        self.start(kind);
        for &byte in text {
            self.text.push(byte);
        }
    }

    pub(crate) fn value(&self) -> Value<'_> {
        match self.kind {
            Kind::Str => self.text.get().map_or(Value::Other, Value::Str),
            Kind::Num => self
                .text
                .get()
                .and_then(|text| core::str::from_utf8(text).ok())
                .map_or(Value::Other, Value::Num),
            Kind::True => Value::Bool(true),
            Kind::False => Value::Bool(false),
            Kind::Other => Value::Other,
        }
    }
}

#[derive(Clone, Copy)]
enum Number {
    Minus,
    Zero,
    Int,
    Dot,
    Frac,
    E,
    ESign,
    Exp,
}

#[derive(Clone, Copy)]
enum State {
    /// No message is open.
    Outside,
    /// After `{`: a key or `}`.
    KeyOrClose,
    /// After `,` in an object: a key.
    Key,
    /// After a key: `:`.
    Colon,
    /// After `:` or after `,` in an array: a value.
    Value,
    /// After `[`: a value or `]`.
    ValueOrClose,
    /// After a value: `,` or the close of the container.
    AfterValue,
    Str {
        key: bool,
    },
    Escape {
        key: bool,
    },
    /// In `\u`: `left` hexadecimal digits are still to come, and `code` has the digits so far.
    Hex {
        key: bool,
        left: u8,
        code: u16,
    },
    Number(Number),
    /// The bytes of `true`, `false` or `null` that are still to come.
    Word(&'static [u8]),
}

/// The scan of the JSON grammar for a stream of objects.
pub(crate) struct Scan {
    state: State,
    /// The kind of each open container, one bit for each level: 1 is an object, 0 is an array.
    /// Bit 0 is the innermost level.
    kinds: u64,
    /// The number of open containers. 0 when no message is open. 1 in the top level of a message.
    depth: u8,
    /// The key of the open member of the top level, with its escapes decoded.
    key: Text<KEY_BYTES>,
    /// The open value of the top level: a string with its escapes decoded, or the text of a number.
    value: Kept,
    /// How many messages the grammar stopped, counted from the start of the scan (A 186).
    refused: u32,
}

impl Scan {
    pub(crate) const fn new() -> Scan {
        Scan {
            state: State::Outside,
            kinds: 0,
            depth: 0,
            key: Text::new(),
            value: Kept::new(),
            refused: 0,
        }
    }

    /// How many messages the grammar stopped, counted from the start of the scan (A 186).
    pub(crate) const fn refused_load(&self) -> u32 {
        self.refused
    }

    /// Takes the next byte of the stream. Gives each member of the top level to `member` when its value ends.
    ///
    /// A byte that the grammar does not allow stops the open message, and the scan counts it as refused.
    /// The scan then looks at the same byte again outside a message, so a `{` starts the next message.
    pub(crate) fn step(&mut self, byte: u8, member: &mut Member<'_>) -> Step {
        if let State::Outside = self.state {
            return if byte == b'{' {
                self.open(true);
                Step::Start
            } else {
                Step::Outside
            };
        }
        if self.inside(byte, member) {
            if self.depth == 0 {
                self.state = State::Outside;
                Step::End
            } else {
                Step::Inside
            }
        } else {
            self.refused = self.refused.saturating_add(1);
            self.state = State::Outside;
            self.kinds = 0;
            self.depth = 0;
            self.step(byte, member)
        }
    }

    /// Moves the open message on by one byte. False if the grammar does not allow the byte.
    fn inside(&mut self, byte: u8, member: &mut Member<'_>) -> bool {
        let white = matches!(byte, b' ' | b'\t' | b'\n' | b'\r');
        match self.state {
            State::Outside => false,
            State::KeyOrClose => match byte {
                b'"' => self.key(),
                b'}' => self.close(true, member),
                _ => white,
            },
            State::Key => match byte {
                b'"' => self.key(),
                _ => white,
            },
            State::Colon => match byte {
                b':' => self.go(State::Value),
                _ => white,
            },
            State::Value => white || self.value(byte),
            State::ValueOrClose => match byte {
                b']' => self.close(false, member),
                _ => white || self.value(byte),
            },
            State::AfterValue => match byte {
                b',' if self.kinds & 1 == 1 => self.go(State::Key),
                b',' => self.go(State::Value),
                b'}' => self.close(true, member),
                b']' => self.close(false, member),
                _ => white,
            },
            State::Str { key } => match byte {
                b'"' if key => self.go(State::Colon),
                b'"' => self.end(member),
                b'\\' => self.go(State::Escape { key }),
                0..0x20 => false,
                _ => self.text(key, byte),
            },
            State::Escape { key } => {
                let decoded = match byte {
                    b'"' | b'\\' | b'/' => byte,
                    b'b' => 0x08,
                    b'f' => 0x0c,
                    b'n' => b'\n',
                    b'r' => b'\r',
                    b't' => b'\t',
                    b'u' => {
                        return self.go(State::Hex {
                            key,
                            left: 4,
                            code: 0,
                        });
                    }
                    _ => return false,
                };
                self.text(key, decoded) && self.go(State::Str { key })
            }
            State::Hex { key, left, code } => {
                let Some(digit) = char::from(byte).to_digit(16) else {
                    return false;
                };
                let code = (code << 4) | digit as u16;
                if left > 1 {
                    self.go(State::Hex {
                        key,
                        left: left - 1,
                        code,
                    })
                } else {
                    let decoded =
                        char::from_u32(code.into()).unwrap_or(char::REPLACEMENT_CHARACTER);
                    for &byte in decoded.encode_utf8(&mut [0; 4]).as_bytes() {
                        self.text(key, byte);
                    }
                    self.go(State::Str { key })
                }
            }
            State::Number(number) => self.number(number, byte, member),
            State::Word(rest) => match rest.split_first() {
                Some((&next, [])) if next == byte => self.end(member),
                Some((&next, rest)) if next == byte => self.go(State::Word(rest)),
                Some(_) | None => false,
            },
        }
    }

    /// The opening quote of a key.
    fn key(&mut self) -> bool {
        if self.depth == 1 {
            self.key.clear();
        }
        self.go(State::Str { key: true })
    }

    /// The first byte of a value.
    fn value(&mut self, byte: u8) -> bool {
        let (kind, state) = match byte {
            b'"' => (Kind::Str, State::Str { key: false }),
            b'{' => return self.start(Kind::Other) && self.open(true),
            b'[' => return self.start(Kind::Other) && self.open(false),
            b'-' => (Kind::Num, State::Number(Number::Minus)),
            b'0' => (Kind::Num, State::Number(Number::Zero)),
            b'1'..=b'9' => (Kind::Num, State::Number(Number::Int)),
            b't' => (Kind::True, State::Word(b"rue")),
            b'f' => (Kind::False, State::Word(b"alse")),
            b'n' => (Kind::Other, State::Word(b"ull")),
            _ => return false,
        };
        self.start(kind);
        if let Kind::Num = kind {
            self.text(false, byte);
        }
        self.go(state)
    }

    /// The next byte of a number. A byte that ends a complete number goes on as the byte after the value.
    fn number(&mut self, number: Number, byte: u8, member: &mut Member<'_>) -> bool {
        let digit = byte.is_ascii_digit();
        let next = match (number, byte) {
            (Number::Minus, b'0') => Some(Number::Zero),
            (Number::Minus, _) if digit => Some(Number::Int),
            (Number::Int, _) if digit => Some(Number::Int),
            (Number::Zero | Number::Int, b'.') => Some(Number::Dot),
            (Number::Dot | Number::Frac, _) if digit => Some(Number::Frac),
            (Number::Zero | Number::Int | Number::Frac, b'e' | b'E') => Some(Number::E),
            (Number::E, b'+' | b'-') => Some(Number::ESign),
            (Number::E | Number::ESign | Number::Exp, _) if digit => Some(Number::Exp),
            (
                Number::Minus
                | Number::Zero
                | Number::Int
                | Number::Dot
                | Number::Frac
                | Number::E
                | Number::ESign
                | Number::Exp,
                _,
            ) => None,
        };
        match next {
            Some(next) => self.text(false, byte) && self.go(State::Number(next)),
            None => {
                let complete = matches!(
                    number,
                    Number::Zero | Number::Int | Number::Frac | Number::Exp
                );
                complete && self.end(member) && self.inside(byte, member)
            }
        }
    }

    /// Keeps a byte of a key or a value of the top level.
    fn text(&mut self, key: bool, byte: u8) -> bool {
        if self.depth == 1 {
            if key {
                self.key.push(byte);
            } else {
                self.value.text.push(byte);
            }
        }
        true
    }

    /// A value starts. In the top level, the scan keeps its kind and its text.
    fn start(&mut self, kind: Kind) -> bool {
        if self.depth == 1 {
            self.value.start(kind);
        }
        true
    }

    /// A value ends. In the top level, `member` gets the key and the value.
    fn end(&mut self, member: &mut Member<'_>) -> bool {
        if self.depth == 1
            && let Some(key) = self.key.get()
        {
            member(key, self.value.value());
        }
        self.go(State::AfterValue)
    }

    fn go(&mut self, state: State) -> bool {
        self.state = state;
        true
    }

    fn open(&mut self, object: bool) -> bool {
        if self.depth == MAX_DEPTH {
            return false;
        }
        self.kinds = (self.kinds << 1) | u64::from(object);
        self.depth += 1;
        self.go(if object {
            State::KeyOrClose
        } else {
            State::ValueOrClose
        })
    }

    fn close(&mut self, object: bool, member: &mut Member<'_>) -> bool {
        if (self.kinds & 1 == 1) != object {
            return false;
        }
        self.kinds >>= 1;
        self.depth = self.depth.saturating_sub(1);
        self.end(member)
    }
}

/// The number as an integer, if it has an integer value.
fn integer(text: &str) -> Option<i64> {
    if !text.contains(['.', 'e', 'E']) {
        return text.parse().ok();
    }
    let real: f64 = text.parse().ok()?;
    let whole = real as i64;
    (whole as f64 == real && real.abs() < 9.2e18).then_some(whole)
}
