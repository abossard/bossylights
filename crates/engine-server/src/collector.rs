//! The collector of the session log (SESSION-LOG): the way of the numbers and the traces of the file
//! to the address that the operator typed. Only this file knows OpenTelemetry.
//!
//! ```text
//! thread "session log": a trace --> spans ---> queue ---> thread of the SDK --+
//!                       a load ---> numbers <--- each second, thread of the SDK --+--> Client --> collector
//! ```
//!
//! The thread that writes the file never waits for the network. A lost collector loses its spans, and
//! the file has them. The collector counts them, so a load says how many it did not get.
//! The engine makes the requests itself, and with no exporter of OpenTelemetry: such an exporter also
//! uses the headers and the settings that the computer has for other programs.

use crate::session_log::Session;
use opentelemetry::metrics::{Meter, MeterProvider as _};
use opentelemetry::trace::{
    SpanContext, SpanId, SpanKind, Status, TraceFlags, TraceId, TraceState,
};
use opentelemetry::{InstrumentationScope, KeyValue};
use opentelemetry_proto::tonic::collector::metrics::v1::ExportMetricsServiceRequest;
use opentelemetry_proto::tonic::collector::trace::v1::ExportTraceServiceRequest;
use opentelemetry_proto::transform::trace::tonic::group_spans_by_resource_and_scope;
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::error::{OTelSdkError, OTelSdkResult};
use opentelemetry_sdk::metrics::data::ResourceMetrics;
use opentelemetry_sdk::metrics::exporter::PushMetricExporter;
use opentelemetry_sdk::metrics::{PeriodicReader, SdkMeterProvider, Temporality};
use opentelemetry_sdk::trace::{
    BatchConfigBuilder, BatchSpanProcessor, SpanData, SpanEvents, SpanExporter, SpanLinks,
    SpanProcessor as _,
};
use projection::Trace;
use serde::{Deserialize as _, Serialize};
use serde_json::Value;
use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fmt;
use std::io::{self, ErrorKind, Read, Write};
use std::net::{SocketAddrV4, TcpStream};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, UNIX_EPOCH};

const NAME: &str = "bossylights";
/// The time between two requests with the numbers, and the longest time that a span waits.
const PERIOD: Duration = Duration::from_secs(1);
/// The time for one request, from the connection to the answer.
const LIMIT: Duration = Duration::from_secs(2);
/// The spans that wait, and the spans of one request.
const ROOM: usize = 2048;
const BATCH: usize = 512;

/// Sends until it goes. Then no request starts, and nobody waits for the one that is on its way.
pub(crate) struct Collector {
    session: Session,
    client: Arc<Client>,
    spans: BatchSpanProcessor,
    metrics: SdkMeterProvider,
    meter: Meter,
    numbers: Arc<Mutex<Numbers>>,
    counts: Arc<Mutex<Spans>>,
}

/// The spans that the collector did not take: each other span of the traces up to now is with it.
#[derive(Clone, Copy, Debug, Default, Serialize)]
pub(crate) struct Spans {
    /// They go out with the next requests, or are on their way. At most [`ROOM`].
    waiting: usize,
    lost: u64,
}

impl Spans {
    /// A trace with `new` spans came: all of them wait, or all are lost. `true` when they wait.
    fn come(&mut self, new: usize) -> bool {
        let room = self.waiting + new <= ROOM;
        if room {
            self.waiting += new;
        } else {
            self.lose(new);
        }
        room
    }

    /// The request with `sent` spans ended, and the collector `took` them or not.
    fn end(&mut self, sent: usize, took: bool) {
        self.waiting -= sent;
        if !took {
            self.lose(sent);
        }
    }

    fn lose(&mut self, spans: usize) {
        self.lost += u64::try_from(spans).unwrap_or(u64::MAX);
    }
}

/// The numbers of the last load: for each metric its values. A value of an entry of a list has the
/// number of its output as `output`, and with no output its place in the list, from 1, as `place`.
type Numbers = BTreeMap<String, Vec<(Option<Entry>, f64)>>;
type Entry = (&'static str, i64);
/// What hears whether the collector took a request, and `None` when no more request goes out.
type Answers = Box<dyn Fn(Option<bool>) + Send>;

impl Collector {
    /// Sends the `session` to the collector at `to`, and tells `answers` after each request.
    pub(crate) fn start(
        to: SocketAddrV4,
        session: Session,
        answers: impl Fn(Option<bool>) + Send + 'static,
    ) -> Self {
        let client = Arc::new(Client {
            to,
            turn: Mutex::default(),
            answers: Mutex::new(Some(Box::new(answers))),
        });
        // An empty builder, because the other one adds what the computer says about itself.
        let resource = Resource::builder_empty()
            .with_service_name(NAME)
            .with_attribute(KeyValue::new("session.id", session.name()))
            .build();
        let counts = Arc::<Mutex<Spans>>::default();
        let exporter = || Exporter {
            client: Arc::clone(&client),
            counts: Arc::clone(&counts),
            resource: resource.clone(),
        };
        let batches = BatchConfigBuilder::default()
            .with_max_queue_size(ROOM)
            .with_max_export_batch_size(BATCH)
            .with_scheduled_delay(PERIOD);
        let spans = BatchSpanProcessor::builder(exporter())
            .with_batch_config(batches.build())
            .build();
        let reader = PeriodicReader::builder(exporter()).with_interval(PERIOD);
        let metrics = SdkMeterProvider::builder()
            .with_reader(reader.build())
            .with_resource(resource.clone())
            .build();
        Self {
            session,
            client,
            spans,
            meter: metrics.meter(NAME),
            metrics,
            numbers: Arc::default(),
            counts,
        }
    }

    pub(crate) fn to(&self) -> SocketAddrV4 {
        self.client.to
    }

    /// Sends `trace`, which has the line `line` of the file, or loses it when too many spans wait.
    pub(crate) fn trace(&self, line: u64, trace: &Trace) {
        let spans = spans(self.session, line, trace);
        if locked(&self.counts).come(spans.len()) {
            for span in spans {
                self.spans.on_end(span);
            }
        }
    }

    /// The spans up to the last trace that the collector did not take.
    pub(crate) fn spans(&self) -> Spans {
        *locked(&self.counts)
    }

    /// Each number in `load` is a metric from now on, in place of the numbers before.
    pub(crate) fn load(&self, load: &impl Serialize) {
        let mut now = Numbers::new();
        add_numbers(
            &serde_json::to_value(load).unwrap_or_default(),
            "",
            None,
            &mut now,
        );
        let mut numbers = locked(&self.numbers);
        let new: Vec<String> = (now.keys())
            .filter(|name| !numbers.contains_key(*name))
            .cloned()
            .collect();
        // A name stays, because its gauge stays. A gauge with no value sends nothing.
        numbers.values_mut().for_each(Vec::clear);
        numbers.extend(now);
        drop(numbers);
        for name in new {
            self.add_gauge(name);
        }
    }

    fn add_gauge(&self, name: String) {
        let numbers = Arc::clone(&self.numbers);
        let gauge = self.meter.f64_observable_gauge(name.clone());
        let gauge = gauge.with_callback(move |gauge| {
            for (entry, value) in locked(&numbers).get(&name).into_iter().flatten() {
                let entry = entry.map(|(key, number)| KeyValue::new(key, number));
                gauge.observe(*value, entry.as_slice());
            }
        });
        gauge.build();
    }
}

impl Drop for Collector {
    fn drop(&mut self) {
        self.client.close();
        // The thread with the numbers ends only when the SDK told it to and waited for it. The
        // thread with the spans ends alone.
        let metrics = self.metrics.clone();
        let ends = thread::Builder::new().name("old collector".into());
        let _ = ends.spawn(move || metrics.shutdown());
    }
}

fn locked<T>(shared: &Mutex<T>) -> MutexGuard<'_, T> {
    shared.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Adds each number in `value` to `numbers`. The name of its metric is the way to it: `name`, and
/// the keys below it. `entry` is the entry of a list that has it. A time is in seconds.
fn add_numbers(value: &Value, name: &str, entry: Option<Entry>, numbers: &mut Numbers) {
    let mut add = |number| {
        let values = numbers.entry(name.to_owned()).or_default();
        values.push((entry, number));
    };
    match value {
        Value::Number(number) => number.as_f64().into_iter().for_each(add),
        Value::Object(_) if let Ok(time) = Duration::deserialize(value) => add(time.as_secs_f64()),
        Value::Object(fields) => {
            let output = fields.get("output").and_then(Value::as_i64);
            let entry = output.map(|output| ("output", output)).or(entry);
            for (key, value) in fields.iter().filter(|(key, _)| *key != "output") {
                let point = if name.is_empty() { "" } else { "." };
                add_numbers(value, &format!("{name}{point}{key}"), entry, numbers);
            }
        }
        Value::Array(values) => {
            for (place, value) in (1..).zip(values) {
                add_numbers(value, name, Some(("place", place)), numbers);
            }
        }
        Value::Null | Value::Bool(_) | Value::String(_) => {}
    }
}

/// A part of a trace, from `start` to `end` in ns of the engine clock.
struct Step {
    name: Cow<'static, str>,
    start: u64,
    end: u64,
}

/// The steps of `trace`. The first one is all of it, and the others are in it.
fn steps(trace: &Trace) -> Vec<Step> {
    let step = |name, start, end| Step { name, start, end };
    let (name, ago, way) = match trace {
        Trace::Preview {
            at,
            begun,
            made,
            taken,
        } => {
            return vec![
                step("Preview".into(), *at, *taken),
                step("Wait".into(), *at, *begun),
                step("Calculation".into(), *begun, *made),
                step("Send".into(), *made, *taken),
            ];
        }
        Trace::Press { act, ago, way, .. } => (*act, ago.unwrap_or(0), way),
        Trace::Report { way, .. } => ("Report", 0, way),
        Trace::Beat { way, .. } => ("Beat", 0, way),
    };
    let read = way.at + u64::from(way.read);
    let mut steps = match trace {
        Trace::Beat {
            came,
            found,
            step: next,
            ..
        } => {
            let [came, found] = [came, found].map(|until| way.at + u64::from(*until));
            vec![
                step("Input block".into(), way.at, came),
                step("Beat detection".into(), came, found),
                step("Read".into(), found, read),
                step("FX step".into(), read, *next),
            ]
        }
        Trace::Press { .. } | Trace::Report { .. } | Trace::Preview { .. } => {
            vec![step("Read".into(), way.at, read)]
        }
    };
    if let Some(frame) = way.frame {
        let sent = frame.at + u64::from(frame.work);
        steps.push(step("Engine frame".into(), frame.at, sent));
        let outputs = way.outputs.iter();
        steps.extend(outputs.map(|took| {
            let name = format!("Output {}", took.output);
            step(name.into(), sent, took.at)
        }));
    }
    let start = way.at.saturating_sub(ago.into());
    let end = steps.iter().map(|step| step.end).max().unwrap_or(read);
    steps.insert(0, step(name.into(), start, end));
    steps
}

/// The spans of `trace`. The ID of the trace is the ID of the `session` and the number of the
/// `line`, so the collector and the file lead to each other.
fn spans(session: Session, line: u64, trace: &Trace) -> Vec<SpanData> {
    let trace_id = TraceId::from(u128::from(session.id) << 64 | u128::from(line));
    // The first span of a trace has the number 1, because no ID is 0.
    let id = |number: u64| SpanId::from(line << 16 | number);
    let time = |at| UNIX_EPOCH + Duration::from_millis(session.start) + Duration::from_nanos(at);
    let numbered = (1..).zip(steps(trace));
    let span = |(number, step): (u64, Step)| SpanData {
        span_context: SpanContext::new(
            trace_id,
            id(number),
            TraceFlags::SAMPLED,
            false,
            TraceState::default(),
        ),
        parent_span_id: if number == 1 { SpanId::INVALID } else { id(1) },
        parent_span_is_remote: false,
        span_kind: SpanKind::Internal,
        name: step.name,
        start_time: time(step.start),
        end_time: time(step.end),
        attributes: Vec::new(),
        dropped_attributes_count: 0,
        events: SpanEvents::default(),
        links: SpanLinks::default(),
        status: Status::Unset,
        instrumentation_scope: InstrumentationScope::builder(NAME).build(),
    };
    numbered.map(span).collect()
}

/// Gives what the SDK collected to the client, as OTLP in JSON.
#[derive(Debug)]
struct Exporter {
    client: Arc<Client>,
    counts: Arc<Mutex<Spans>>,
    resource: Resource,
}

impl SpanExporter for Exporter {
    async fn export(&self, batch: Vec<SpanData>) -> OTelSdkResult {
        let sent = batch.len();
        let resource_spans = group_spans_by_resource_and_scope(batch, &(&self.resource).into());
        let request = ExportTraceServiceRequest { resource_spans };
        let answer = self.client.send("/v1/traces", &request);
        locked(&self.counts).end(sent, answer.is_ok());
        answer
    }
}

impl PushMetricExporter for Exporter {
    async fn export(&self, metrics: &ResourceMetrics) -> OTelSdkResult {
        let request = ExportMetricsServiceRequest::from(metrics);
        self.client.send("/v1/metrics", &request)
    }

    fn force_flush(&self) -> OTelSdkResult {
        Ok(())
    }

    fn shutdown_with_timeout(&self, _: Duration) -> OTelSdkResult {
        Ok(())
    }

    fn temporality(&self) -> Temporality {
        Temporality::Cumulative
    }
}

/// Makes each request, one at a time, and only to `to`.
struct Client {
    to: SocketAddrV4,
    /// Whoever has it makes a request.
    turn: Mutex<()>,
    /// `None` when it is closed: no request starts then, and the end of the last one tells nobody.
    answers: Mutex<Option<Answers>>,
}

impl fmt::Debug for Client {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        to.debug_tuple("Client").field(&self.to).finish()
    }
}

impl Client {
    /// Does not wait for the request that is on its way.
    fn close(&self) {
        if let Some(answers) = locked(&self.answers).take() {
            answers(None);
        }
    }

    fn send(&self, path: &str, body: &impl Serialize) -> OTelSdkResult {
        let failed = |error: &dyn fmt::Display| OTelSdkError::InternalFailure(error.to_string());
        let body = serde_json::to_vec(body).map_err(|error| failed(&error))?;
        let _turn = locked(&self.turn);
        if locked(&self.answers).is_none() {
            return Err(OTelSdkError::AlreadyShutdown);
        }
        let sent = post(self.to, path, &body);
        if let Some(answers) = locked(&self.answers).as_ref() {
            answers(Some(sent.is_ok()));
        }
        sent.map_err(|error| failed(&error))
    }
}

/// Sends `body` to `path` of the collector at `to`, and reads whether it took it. The request says
/// nothing about the computer, and it follows no other address.
fn post(to: SocketAddrV4, path: &str, body: &[u8]) -> io::Result<()> {
    let until = Instant::now() + LIMIT;
    let stream = TcpStream::connect_timeout(&to.into(), LIMIT)?;
    let mut connection = Connection { stream, until };
    let length = body.len();
    let mut request = format!(
        "POST {path} HTTP/1.1\r\nHost: {to}\r\nContent-Type: application/json\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n"
    )
    .into_bytes();
    request.extend(body);
    connection.write_all(&request)?;
    let mut status = [0; "HTTP/1.1 200".len()];
    connection.read_exact(&mut status)?;
    if status.starts_with(b"HTTP/1.") && status[8..].starts_with(b" 2") {
        Ok(())
    } else {
        Err(ErrorKind::InvalidData.into())
    }
}

/// A connection with one limit for all that it reads and writes.
struct Connection {
    stream: TcpStream,
    until: Instant,
}

impl Connection {
    fn left(&self) -> io::Result<Option<Duration>> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(ErrorKind::TimedOut.into());
        }
        Ok(Some(left))
    }
}

impl Read for Connection {
    fn read(&mut self, bytes: &mut [u8]) -> io::Result<usize> {
        self.stream.set_read_timeout(self.left()?)?;
        self.stream.read(bytes)
    }
}

impl Write for Connection {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.stream.set_write_timeout(self.left()?)?;
        self.stream.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.stream.flush()
    }
}
