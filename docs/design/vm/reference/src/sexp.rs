//! The text form of a program and of a scenario: atoms and lists. `;` starts a comment.
//! An atom in double quotes can have each character: `"/desk/(solo)"`. In it `\"` is a quote
//! and `\\` is a backslash. A quoted atom and a plain atom with equal characters are one atom.

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Sexp {
    Atom(String),
    List(Vec<Sexp>),
}

pub type Res<T> = Result<T, String>;

impl Sexp {
    pub fn atom(&self) -> Res<&str> {
        match self {
            Sexp::Atom(text) => Ok(text),
            Sexp::List(_) => Err(format!("expected a word, found {self}")),
        }
    }

    pub fn list(&self) -> Res<&[Sexp]> {
        match self {
            Sexp::List(items) => Ok(items),
            Sexp::Atom(_) => Err(format!("expected a list, found {self}")),
        }
    }

    /// A list as its first word and the rest.
    pub fn form(&self) -> Res<(&str, &[Sexp])> {
        match self.list()?.split_first() {
            Some((head, rest)) => Ok((head.atom()?, rest)),
            None => Err("expected a form, found ()".into()),
        }
    }
}

impl std::fmt::Display for Sexp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Sexp::Atom(text) if quoted(text) => {
                write!(f, "\"")?;
                for c in text.chars() {
                    if c == '"' || c == '\\' {
                        write!(f, "\\")?;
                    }
                    write!(f, "{c}")?;
                }
                write!(f, "\"")
            }
            Sexp::Atom(text) => write!(f, "{text}"),
            Sexp::List(items) => {
                write!(f, "(")?;
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        write!(f, " ")?;
                    }
                    write!(f, "{item}")?;
                }
                write!(f, ")")
            }
        }
    }
}

/// The atom is written in quotes: a plain atom cannot have these characters.
fn quoted(text: &str) -> bool {
    text.is_empty()
        || text.starts_with('"')
        || text
            .chars()
            .any(|c| c == '(' || c == ')' || c == ';' || c.is_whitespace())
}

/// Each form of the text, in order.
pub fn parse(text: &str) -> Res<Vec<Sexp>> {
    let mut stack: Vec<Vec<Sexp>> = vec![Vec::new()];
    let mut word = String::new();
    let mut comment = false;
    // In a quoted atom, and after a backslash in it.
    let (mut quote, mut escape) = (false, false);
    for c in text.chars().chain(std::iter::once('\n')) {
        if comment {
            comment = c != '\n';
            continue;
        }
        if quote {
            match (escape, c) {
                (true, _) => (escape, _) = (false, word.push(c)),
                (false, '\\') => escape = true,
                (false, '"') => {
                    quote = false;
                    stack
                        .last_mut()
                        .unwrap()
                        .push(Sexp::Atom(std::mem::take(&mut word)));
                }
                (false, _) => word.push(c),
            }
            continue;
        }
        if c == '"' && word.is_empty() {
            quote = true;
            continue;
        }
        if c == ';' || c == '(' || c == ')' || c.is_whitespace() {
            if !word.is_empty() {
                stack
                    .last_mut()
                    .unwrap()
                    .push(Sexp::Atom(std::mem::take(&mut word)));
            }
            match c {
                ';' => comment = true,
                '(' => stack.push(Vec::new()),
                ')' => {
                    let done = stack.pop().unwrap();
                    match stack.last_mut() {
                        Some(outer) => outer.push(Sexp::List(done)),
                        None => return Err("a ) without its (".into()),
                    }
                }
                _ => {}
            }
        } else {
            word.push(c);
        }
    }
    if quote {
        return Err("a quoted word without its end".into());
    }
    if stack.len() != 1 {
        return Err("a ( without its )".into());
    }
    Ok(stack.pop().unwrap())
}
