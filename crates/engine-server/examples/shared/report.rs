//! The report of a tool that measures the engine: it runs each mode, prints a table with the
//! difference to the mode `off` when the modes compare, and writes the file.

use crate::desk::Failure;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, ExitCode, Stdio};

/// The first argument of the process that runs 1 mode and prints its report.
const RUN: &str = "run";

/// `NAME [MODE] [--hour | --seconds N]`, and the options that only the tool knows.
pub struct Tool {
    pub name: &'static str,
    pub modes: &'static [&'static str],
    /// Its own options, for the line that tells how to use it.
    pub options: &'static str,
    /// Why the numbers of 2 modes do not compare. `None` when the table has the difference to `off`.
    pub apart: Option<&'static str>,
    /// Runs 1 mode for some seconds with its own options, and gives the report: each number in it
    /// is a row of the table, and each text in `faults` is a fault of the run.
    pub measure: fn(&str, u64, &[String]) -> Result<Value, Failure>,
}

impl Tool {
    /// Does what the arguments of the process ask for.
    pub fn run(&self) -> ExitCode {
        let arguments: Vec<String> = std::env::args().skip(1).collect();
        let done = match &arguments[..] {
            [run, mode, seconds, own @ ..] if run == RUN => seconds
                .parse()
                .map_err(Failure::from)
                .and_then(|seconds| (self.measure)(mode, seconds, own))
                .map(|report| {
                    println!("{report}");
                    true
                }),
            arguments => match self.asked(arguments) {
                Some((modes, seconds, own)) => self.compare(&modes, seconds, &own),
                None => Err(self.usage()),
            },
        };
        match done {
            Ok(true) => ExitCode::SUCCESS,
            Ok(false) => ExitCode::FAILURE,
            Err(error) => {
                eprintln!("{}: {error}", self.name);
                ExitCode::FAILURE
            }
        }
    }

    pub fn usage(&self) -> Failure {
        let Self { name, options, .. } = self;
        let modes = self.modes.join("|");
        format!("{name} [{modes}] [--hour | --seconds N]{options}").into()
    }

    /// The modes, the seconds of each one and the own options that `arguments` ask for.
    fn asked(&self, arguments: &[String]) -> Option<(Vec<&'static str>, u64, Vec<String>)> {
        let mut arguments = arguments.iter().peekable();
        let mode = arguments
            .next_if(|first| self.modes.contains(&first.as_str()))
            .and_then(|first| self.modes.iter().find(|mode| *mode == first));
        let (mut seconds, mut own) = (60, Vec::new());
        while let Some(option) = arguments.next() {
            match option.as_str() {
                "--hour" => seconds = 60 * 60,
                "--seconds" => seconds = arguments.next()?.parse().ok().filter(|n| *n > 0)?,
                _ => own.push(option.clone()),
            }
        }
        Some((
            mode.map_or(self.modes.to_vec(), |mode| vec![*mode]),
            seconds,
            own,
        ))
    }

    /// Runs each mode in a process of its own, so that no mode counts the memory of another. `false`
    /// when a mode has a fault.
    fn compare(&self, modes: &[&str], seconds: u64, own: &[String]) -> Result<bool, Failure> {
        let name = self.name;
        let mut reports = Map::new();
        for mode in modes {
            eprintln!("{name}: {mode}, {seconds} s");
            let run = Command::new(std::env::current_exe()?)
                .args([RUN, mode, &seconds.to_string()])
                .args(own)
                .stderr(Stdio::inherit())
                .output()?;
            // A mode that fails must not lose the reports of the others.
            let report = (run.status.success())
                .then(|| serde_json::from_slice(&run.stdout).ok())
                .flatten()
                .unwrap_or_else(|| json!({"faults": ["no report"]}));
            reports.insert((*mode).to_owned(), report);
        }
        let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../reports")
            .join(name.replace('_', "-"));
        fs::create_dir_all(&folder)?;
        let time = Command::new("date").arg("+%Y-%m-%d-%H%M%S").output()?;
        let time = String::from_utf8(time.stdout)?;
        let file = folder.canonicalize()?.join(format!("{}.json", time.trim()));
        let mut faults = false;
        for (mode, report) in &reports {
            for fault in report["faults"].as_array().into_iter().flatten() {
                eprintln!("{name}: {mode}: {fault}");
                faults = true;
            }
        }
        print!("{}", self.table(&reports));
        let report = json!({"seconds": seconds, "modes": reports});
        fs::write(&file, serde_json::to_string_pretty(&report)?)?;
        println!("{}", file.display());
        Ok(!faults)
    }

    /// 1 row for each number, 1 column for each mode, and the difference to `off` in brackets, or
    /// below the table why there is none.
    fn table(&self, reports: &Map<String, Value>) -> String {
        let numbers: BTreeMap<&str, BTreeMap<String, f64>> = reports
            .iter()
            .map(|(mode, report)| {
                let mut numbers = BTreeMap::new();
                add_numbers(report, String::new(), &mut numbers);
                (mode.as_str(), numbers)
            })
            .collect();
        let modes: Vec<&str> = (self.modes.iter().copied())
            .filter(|mode| numbers.contains_key(mode))
            .collect();
        let mut rows: Vec<&String> = numbers.values().flat_map(BTreeMap::keys).collect();
        rows.sort_unstable();
        rows.dedup();
        let line = |name: &str, cells: Vec<String>| {
            let cells: String = cells.iter().map(|cell| format!("{cell:>26}")).collect();
            format!("{name:<34}{cells}\n")
        };
        let mut table = line("", modes.iter().map(|mode| (*mode).to_owned()).collect());
        for row in rows {
            let off = numbers.get("off").and_then(|off| off.get(row));
            let cell = |mode: &&str| match (numbers[*mode].get(row), off) {
                (None, _) => "-".to_owned(),
                (Some(number), Some(off)) if *mode != "off" && self.apart.is_none() => {
                    format!("{number} ({:+})", number - off)
                }
                (Some(number), _) => number.to_string(),
            };
            table += &line(row, modes.iter().map(cell).collect());
        }
        if let Some(why) = self.apart {
            table += &format!("No difference to off: {why}\n");
        }
        table
    }
}

/// Adds each number in `value`, with the way to it as its name.
fn add_numbers(value: &Value, name: String, numbers: &mut BTreeMap<String, f64>) {
    let below = |key: &str| match name.as_str() {
        "" => key.to_owned(),
        name => format!("{name}.{key}"),
    };
    if let Some(fields) = value.as_object() {
        for (key, value) in fields {
            add_numbers(value, below(key), numbers);
        }
    } else if let Some(number) = value.as_f64() {
        numbers.insert(name, number);
    }
}

/// How the times in µs spread: a time can be below 0.
pub fn statistics(times: impl IntoIterator<Item = i64>) -> Value {
    let mut times: Vec<i64> = times.into_iter().collect();
    times.sort_unstable();
    let percentile = |percent: usize| {
        let place = (times.len() * percent).div_ceil(100).checked_sub(1)?;
        times.get(place)
    };
    json!({
        "samples": times.len(),
        "least": times.first(),
        "median": percentile(50),
        "p95": percentile(95),
        "worst": percentile(100),
    })
}
