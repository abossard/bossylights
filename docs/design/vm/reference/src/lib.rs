//! The reference interpreter of #519: slow, plain, exact. It is the executable form of
//! `docs/design/vm/semantics.md`. It is written from the design pages, not from the code
//! of the engine. Speed does not matter here: each rule is one function.

mod input_detail;
pub mod kernel;
pub mod machine;
pub mod mix;
pub mod output_reports;
pub mod output_trace;
pub mod program;
pub mod scenario;
pub mod sexp;
pub mod today;
