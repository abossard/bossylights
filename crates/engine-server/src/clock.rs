//! Virtual time: a debug build only, with `--clock virtual`. The engine time moves in 2
//! cases only, and stands still between them:
//!
//! | What comes | The engine runs |
//! |---|---|
//! | a command from a client | 1 engine frame at once, and the server publishes its picture directly |
//! | `POST /test/advance`, a time span in milliseconds as its body | each engine frame of the span at full speed, on the schedule of the engine |
//!
//! `POST /test/beats` runs no engine frame. Its body is a JSON list of beats of a tempo
//! source, as a source sends them: `[{"source": "Audio", "time": -400.5, "bpm": 60}]`, the
//! source (Audio or VirtualDJ), the engine time of the beat in milliseconds, and the tempo
//! in beats a minute or `null`. A beat of VirtualDJ can also have its place `pos` in the
//! song, a whole number, and `change`: `true` or `false`. An entry with `tempo` in place
//! of `bpm` is the tempo of the song that VirtualDJ sends with no beat:
//! `{"source": "VirtualDJ", "time": 120, "tempo": 125.996948}`. The beats wait. Before each
//! engine frame, of an advance or of a command, the clock gets each beat up to the time of
//! that frame, in the order they came ([`engine::Beats`]).
//!
//! `POST /test/inputs` runs no engine frame either. Its body is a JSON list of names, for
//! example `["BlackHole 2ch", "Mixer"]`: the audio inputs that the engine finds from now on, in
//! place of the devices of the system. In virtual time no code opens a device: a selected
//! device in the list counts as open.
//!
//! `POST /test/samples?time=<ms>` runs no engine frame either. Its body is the samples of a
//! sound as the audio input gives them: `f32`, the low byte first, 1 channel, 30,000 samples
//! a second. `time` is the engine time of the first sample in milliseconds, with a fraction if
//! it needs one. The samples wait. Before each engine frame, of an advance or of a command,
//! the input part reads each block of them that ends by the time of that frame, and the beats
//! of the Audio source that it finds go to the clock as the beats above do ([`beat_input`]).
//! With `&input=<n>` the sound comes from the device at place `n` of the list of
//! `/test/inputs`, from 1. The desk hears it only while that device is open: it drops the sound
//! of another device, and the sound of a device that closes stops. Without `input` the desk
//! hears the sound with each choice. A script of an FX draws shortly before the engine frame that
//! shows its picture, so after an engine frame the input part reads the sound up to the next one.
//!
//! `POST /test/os2l?time=<ms>` runs no engine frame either. Its body is bytes of an OS2L
//! connection as VirtualDJ sends them, any piece of a message or more than one message.
//! `time` is the engine time in milliseconds at which they arrive, with a fraction if it
//! needs one: it is the stamp of each beat in them. The bytes wait. Before each engine frame,
//! of an advance or of a command, the decoder of the crate `os2l` gets each piece of bytes up
//! to the time of that frame, in the order they came, and each beat of the source VirtualDJ
//! that they hold, and each tempo of a song, goes to the clock as the beats above do
//! ([`beat_input::Replay`]). In virtual time no code opens a socket.
//!
//! `POST /test/late` runs no engine frame either. Its body is a time in milliseconds: from now on
//! each engine frame, of an advance or of a command, comes so much later than the engine asked
//! for, as on a computer that is busy. 0 ends it.
//!
//! After each engine frame the server waits until each output wrote each frame that it
//! got: the next engine frame starts only after that. A DMX USB Pro has no wait for its
//! link and drops no frame ([`outputs::open_virtual`]). The reply of an advance is JSON:
//! the engine frames it ran, the engine time after it, and for each output and each device
//! that it sent to since the last reply the engine time of each frame, all in milliseconds:
//! `{"frames": 6, "now": 100.0, "outputs": [{"output": 1, "kind": {"Ddp": …}, "times": [16.6]}]}`.
//! The device of a frame is the one of its output in the snapshot of its engine frame. The
//! frames of commands are in the next reply.
//!
//! An advance starts after Doctor saw the picture before it, and its reply comes after Doctor saw
//! the picture at its end. So Doctor misses nothing that a person holds for some frames.
//!
//! One engine frame costs about 0.12 ms with a DDP output and a DMX USB Pro, measured by
//! `tests/virtual_clock.rs` on 2026-12-11.
//!
//! A release build has none of this: its types have no value.

#[cfg(debug_assertions)]
pub use on::Virtual;
#[cfg(debug_assertions)]
pub(crate) use on::{Asks, Ticking, answer, asked, routes};

#[cfg(not(debug_assertions))]
pub use off::Virtual;
#[cfg(not(debug_assertions))]
pub(crate) use off::{Asks, Ticking, answer, asked, routes};

#[cfg(debug_assertions)]
mod on {
    use crate::{Api, Reading, Sources, query};
    use axum::Router;
    use axum::body::Bytes;
    use axum::extract::{DefaultBodyLimit, State};
    use axum::http::{StatusCode, Uri};
    use axum::response::{IntoResponse, Response};
    use axum::routing::post;
    use beat_input::{Hearing, Input, NotSamples, Replay};
    use engine::{Beats, Engine, Event, Open, ProjectView, Sender, Snapshot, TickFailed, Wakes};
    use engine_core::{
        Outcome, OutputKind, OutputNumber, Project, ProjectOutput, SourceBeat, TempoSource, Text,
        Universes,
    };
    use std::io;
    use std::num::NonZeroUsize;
    use std::sync::Arc;
    use std::time::Duration;
    use tokio::sync::{mpsc, oneshot};

    /// An engine in virtual time, before the server takes it ([`crate::serve_on`]).
    pub struct Virtual {
        wakes: Wakes,
        beats: Beats,
    }

    impl Virtual {
        /// Starts the engine in virtual time, its outputs opened for it. No engine frame
        /// comes before the server asks for one.
        pub fn start(universes: Universes) -> io::Result<(Engine, Sender, Self)> {
            Self::start_with(universes, Box::new(outputs::open_virtual))
        }

        /// [`Virtual::start`], with `open` making the devices.
        pub fn start_with(universes: Universes, open: Open) -> io::Result<(Engine, Sender, Self)> {
            let (mut engine, sender, wakes) = Engine::start_virtual(universes, open)?;
            let beats = engine
                .beats()
                .ok_or_else(|| io::Error::other("the beats of the engine are taken"))?;
            Ok((engine, sender, Self { wakes, beats }))
        }

        /// The reader's end and the end of the commands and the route.
        pub(crate) fn parts(self, sources: &Sources) -> (Ticking, Asks) {
            let (asks, asked) = mpsc::unbounded_channel();
            (
                Ticking {
                    wakes: self.wakes,
                    beats: self.beats,
                    waiting: Vec::new(),
                    sounded: Vec::new(),
                    hearing: Hearing::new(),
                    input: sources.input.clone(),
                    device: None,
                    replay: Replay::of(&sources.virtualdj),
                    late: Duration::ZERO,
                    asks: asked,
                    got: Vec::new(),
                },
                Asks(asks),
            )
        }
    }

    /// What a command or the route asks the reader for.
    pub(crate) enum Ask {
        /// 1 engine frame, for a command.
        Frame(oneshot::Sender<()>),
        /// The engine frames of a time span.
        Advance(Duration, oneshot::Sender<io::Result<Advanced>>),
        /// Beats of a tempo source, which wait for their frame.
        Beats(Vec<SourceBeat>, oneshot::Sender<()>),
        /// The samples of a sound, and the engine time of its first sample in nanoseconds:
        /// they wait for their frame. With the place of the device that they come from.
        Samples(
            i64,
            Option<NonZeroUsize>,
            Bytes,
            oneshot::Sender<Result<(), NotSamples>>,
        ),
        /// The names of the audio inputs that the engine finds.
        Inputs(Vec<Text>, oneshot::Sender<()>),
        /// The bytes of an OS2L connection, and the engine time in nanoseconds at which
        /// they arrive: they wait for their frame.
        Os2l(i64, Bytes, oneshot::Sender<()>),
        /// Each engine frame comes so much later than the engine asked for.
        Late(Duration, oneshot::Sender<()>),
    }

    /// What an advance ran.
    pub(crate) struct Advanced {
        frames: u64,
        now: Duration,
        /// [`Ticking::got`], taken.
        got: Vec<Got>,
    }

    /// The frames that 1 output sent to 1 device.
    struct Got {
        /// The number a client counts.
        output: u8,
        /// `None` for a device that a test brought, or when the project of the engine
        /// frame is not known.
        kind: Option<OutputKind>,
        /// The time each frame was due, and its engine time.
        frames: Vec<(Duration, Duration)>,
    }

    /// The end of the commands and the route: they ask the reader.
    #[derive(Clone)]
    pub(crate) struct Asks(mpsc::UnboundedSender<Ask>);

    impl Asks {
        /// 1 engine frame, published. Returns once the reader published it.
        pub(crate) async fn frame(&self) {
            let (done, ran) = oneshot::channel();
            if self.0.send(Ask::Frame(done)).is_ok() {
                let _ = ran.await;
            }
        }

        async fn advance(&self, span: Duration) -> io::Result<Advanced> {
            let (done, ran) = oneshot::channel();
            self.0
                .send(Ask::Advance(span, done))
                .map_err(|_| io::Error::other("the engine stopped"))?;
            ran.await
                .map_err(|_| io::Error::other("the engine stopped"))?
        }

        async fn inputs(&self, names: Vec<Text>) -> io::Result<()> {
            let (done, taken) = oneshot::channel();
            self.0
                .send(Ask::Inputs(names, done))
                .map_err(|_| io::Error::other("the engine stopped"))?;
            taken
                .await
                .map_err(|_| io::Error::other("the engine stopped"))
        }

        async fn samples(
            &self,
            time: i64,
            place: Option<NonZeroUsize>,
            bytes: Bytes,
        ) -> io::Result<Result<(), NotSamples>> {
            let (done, taken) = oneshot::channel();
            self.0
                .send(Ask::Samples(time, place, bytes, done))
                .map_err(|_| io::Error::other("the engine stopped"))?;
            taken
                .await
                .map_err(|_| io::Error::other("the engine stopped"))
        }

        async fn os2l(&self, time: i64, bytes: Bytes) -> io::Result<()> {
            let (done, taken) = oneshot::channel();
            self.0
                .send(Ask::Os2l(time, bytes, done))
                .map_err(|_| io::Error::other("the engine stopped"))?;
            taken
                .await
                .map_err(|_| io::Error::other("the engine stopped"))
        }

        async fn late(&self, by: Duration) -> io::Result<()> {
            let (done, taken) = oneshot::channel();
            self.0
                .send(Ask::Late(by, done))
                .map_err(|_| io::Error::other("the engine stopped"))?;
            taken
                .await
                .map_err(|_| io::Error::other("the engine stopped"))
        }

        async fn beats(&self, beats: Vec<SourceBeat>) -> io::Result<()> {
            let (done, taken) = oneshot::channel();
            self.0
                .send(Ask::Beats(beats, done))
                .map_err(|_| io::Error::other("the engine stopped"))?;
            taken
                .await
                .map_err(|_| io::Error::other("the engine stopped"))
        }
    }

    /// The reader's end: the engine's wakes and what is asked of them.
    pub(crate) struct Ticking {
        wakes: Wakes,
        /// The way of the beats to the clock, and the beats that wait for their frame, in
        /// the order they came.
        beats: Beats,
        waiting: Vec<SourceBeat>,
        /// The sounds that wait, and the beats of the sound that the next frame gets.
        hearing: Hearing,
        sounded: Vec<SourceBeat>,
        /// The audio input that the operator selects, and the device that the sounds of
        /// `hearing` come from. `None` for sounds with no device.
        input: Input,
        device: Option<Text>,
        /// The bytes of the OS2L connections that wait, and the beats that they give.
        replay: Replay,
        /// How much later than the engine asks for its frames come.
        late: Duration,
        asks: mpsc::UnboundedReceiver<Ask>,
        /// The frames of each output and device since the last advance answered, in the
        /// order of their first frame.
        got: Vec<Got>,
    }

    impl Ticking {
        /// A picture that carries every command sent before this call: the one of the
        /// next engine frame. `view` is the project that the engine started under.
        pub(crate) fn fresh<'e>(
            &mut self,
            engine: &'e mut Engine,
            view: &ProjectView,
        ) -> Result<&'e Snapshot, TickFailed> {
            let _ = engine.latest(); // asks for the next wake's picture
            self.frame(|| Some(view.at(engine.latest())))
                .map_err(|_| TickFailed)?;
            Ok(engine.latest())
        }

        /// The time of the next engine frame.
        fn next_at(&self) -> io::Result<Duration> {
            Ok(self.wakes.next_at()?.saturating_add(self.late))
        }

        /// Lets 1 engine frame through, at [`Ticking::next_at`], after the clock
        /// got each waiting beat up to that time. Returns once each output wrote each frame
        /// that it got. `project` gives the project of the snapshot of this engine frame:
        /// it names the device of each frame.
        fn frame(&mut self, project: impl FnOnce() -> Option<Project>) -> io::Result<()> {
            let at = self.next_at()?;
            self.give(at);
            self.wakes.set_time(at);
            self.wakes.wake()?;
            let next = self.next_at()?;
            self.hear(nanos(next)); // the scripts draw the picture of the next frame with it
            self.wakes.written()?;
            let project = project();
            for event in self.wakes.events() {
                match event {
                    Event::Handed { output, due, at } => {
                        let kind = match project.clone().and_then(|project| project.output(output))
                        {
                            Some(ProjectOutput::Kind { kind, .. }) => Some(kind),
                            Some(ProjectOutput::Attached { .. }) | None => None,
                        };
                        let output = number(output);
                        let at = (due, at);
                        match self
                            .got
                            .iter_mut()
                            .find(|got| got.output == output && got.kind == kind)
                        {
                            Some(got) => got.frames.push(at),
                            None => self.got.push(Got {
                                output,
                                kind,
                                frames: vec![at],
                            }),
                        }
                    }
                    // The engine dropped it: no device gets it.
                    Event::Came {
                        output,
                        outcome: Outcome::Dropped,
                        due,
                    } => {
                        let output = number(output);
                        for got in self.got.iter_mut().rev().filter(|got| got.output == output) {
                            if let Some(at) =
                                got.frames.iter().rposition(|&(handed, _)| handed == due)
                            {
                                got.frames.remove(at);
                                break;
                            }
                        }
                    }
                    Event::Came { .. } | Event::Counted { .. } => {}
                }
            }
            Ok(())
        }

        /// Reads the OS2L bytes that arrive by `at` and the sound that ends by `at`, then
        /// sends the clock each waiting beat up to `at`, in the order they came: the beats of
        /// the bytes come after the beats of the route, and the beats of the sound come last.
        /// A beat that finds the way full waits for the next frame, and each beat after it too.
        fn give(&mut self, at: Duration) {
            let at = nanos(at);
            let decoded = self.replay.arrive(at, &mut self.waiting);
            self.hear(at);
            self.waiting.append(&mut self.sounded);
            let mut full = false;
            self.waiting.retain(|beat| {
                if !full && beat.time() <= at {
                    full = self.beats.send(*beat).is_err();
                }
                full || beat.time() > at
            });
            self.beats.read_load(decoded);
        }

        /// Reads the sound that ends by `at`, in nanoseconds: its beats wait for their frame, and a
        /// script hears it.
        fn hear(&mut self, at: i64) {
            if self.device.is_some() && self.device != self.input.open() {
                self.device = None;
                self.hearing.stop();
                self.sounded.clear();
            }
            if let Some(until) = self.hearing.hear(at, &mut self.sounded) {
                self.beats.sound(until);
            }
            self.input
                .heard(self.device.and_then(|_| self.hearing.heard(at)));
        }

        /// Adds the samples of a sound that starts at the engine time `time`. `place` is the
        /// place of its device in the list, from 1: the sound is dropped when that device is
        /// not open.
        fn sound(
            &mut self,
            time: i64,
            place: Option<NonZeroUsize>,
            bytes: &[u8],
        ) -> Result<(), NotSamples> {
            let device = place.and_then(|place| {
                let devices = self.input.view().devices;
                devices.get(place.get() - 1).copied()
            });
            if place.is_some() && (device.is_none() || device != self.input.open()) {
                return Ok(());
            }
            self.device = device;
            self.hearing.give(time, bytes)
        }

        /// Runs each engine frame due in `span` after the engine time now, then moves the
        /// engine time to the end of the span. Takes each frame's picture, and publishes
        /// the last.
        async fn advance(&mut self, span: Duration, reading: &mut Reading) -> io::Result<Advanced> {
            let end = self.wakes.now().saturating_add(span);
            let mut frames = 0;
            while self.next_at()? <= end {
                self.frame(|| reading.take())?;
                frames += 1;
                // The other tasks of the server run between 2 engine frames.
                tokio::task::yield_now().await;
            }
            self.wakes.set_time(end);
            reading.look();
            Ok(Advanced {
                frames,
                now: end,
                got: std::mem::take(&mut self.got),
            })
        }
    }

    /// The next ask. Never with no virtual clock.
    pub(crate) async fn asked(ticking: &mut Option<Ticking>) -> Ask {
        match ticking {
            Some(ticking) => match ticking.asks.recv().await {
                Some(ask) => ask,
                None => std::future::pending().await,
            },
            None => std::future::pending().await,
        }
    }

    /// Does what `ask` asks, and answers it.
    pub(crate) async fn answer(ticking: &mut Option<Ticking>, ask: Ask, reading: &mut Reading) {
        let Some(ticking) = ticking else { return };
        match ask {
            Ask::Frame(done) => {
                if ticking.frame(|| reading.take()).is_ok() {
                    reading.look();
                }
                let _ = done.send(());
            }
            Ask::Advance(span, done) => {
                let _ = done.send(ticking.advance(span, reading).await);
            }
            Ask::Beats(beats, done) => {
                ticking.waiting.extend(beats);
                let _ = done.send(());
            }
            Ask::Samples(time, place, bytes, done) => {
                let _ = done.send(ticking.sound(time, place, &bytes));
            }
            Ask::Inputs(names, done) => {
                ticking.input.list(names);
                let _ = done.send(());
            }
            Ask::Os2l(time, bytes, done) => {
                ticking.replay.give(time, &bytes);
                let _ = done.send(());
            }
            Ask::Late(by, done) => {
                ticking.late = by;
                let _ = done.send(());
            }
        }
    }

    /// The debug route of virtual time, when the server has it.
    pub(crate) fn routes(routes: Router<Arc<Api>>, virtual_time: bool) -> Router<Arc<Api>> {
        if virtual_time {
            routes
                .route("/test/advance", post(advance))
                .route("/test/beats", post(beats))
                .route("/test/inputs", post(inputs))
                .route("/test/late", post(late))
                .route("/test/os2l", post(os2l))
                .route(
                    "/test/samples",
                    post(samples).layer(DefaultBodyLimit::disable()),
                )
        } else {
            routes
        }
    }

    /// `POST /test/advance`: the body is the time span in milliseconds.
    async fn advance(State(api): State<Arc<Api>>, body: String) -> Response {
        let Some(asks) = &api.clock else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Ok(span) = body.trim().parse::<u64>() else {
            return (
                StatusCode::BAD_REQUEST,
                "the body is a time span in milliseconds",
            )
                .into_response();
        };
        // Doctor sees what the person did before the span, and what the span gave.
        crate::doctor::looked(&api).await;
        let advanced = asks.advance(Duration::from_millis(span)).await;
        crate::doctor::looked(&api).await;
        match advanced {
            Ok(Advanced { frames, now, got }) => {
                let outputs: Vec<serde_json::Value> = got
                    .into_iter()
                    .map(
                        |Got {
                             output,
                             kind,
                             frames,
                         }| {
                            let times: Vec<f64> =
                                frames.into_iter().map(|(_, at)| milliseconds(at)).collect();
                            serde_json::json!({ "output": output, "kind": kind, "times": times })
                        },
                    )
                    .collect();
                serde_json::json!({
                    "frames": frames,
                    "now": milliseconds(now),
                    "outputs": outputs,
                })
                .to_string()
                .into_response()
            }
            Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
        }
    }

    /// `POST /test/beats`: the body is a JSON list of beats, as the top of this file says.
    async fn beats(State(api): State<Arc<Api>>, body: String) -> Response {
        let Some(asks) = &api.clock else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Some(beats) = heard(&body) else {
            return (
                StatusCode::BAD_REQUEST,
                "the body is a list of beats, each with \"source\": \"Audio\" or \"VirtualDJ\", \"time\" in milliseconds, and \"bpm\": 30 to 300 or null, and for VirtualDJ \"pos\": a whole number and \"change\": true or false; or the tempo of the song, with \"source\": \"VirtualDJ\", \"time\" and \"tempo\": 30 to 300",
            )
                .into_response();
        };
        match asks.beats(beats).await {
            Ok(()) => StatusCode::OK.into_response(),
            Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
        }
    }

    /// `POST /test/inputs`: the body is a JSON list of names, as the top of this file says.
    async fn inputs(State(api): State<Arc<Api>>, body: String) -> Response {
        let Some(asks) = &api.clock else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Ok(names) = serde_json::from_str(&body) else {
            return (
                StatusCode::BAD_REQUEST,
                "the body is a JSON list of names, each of at most 128 bytes",
            )
                .into_response();
        };
        match asks.inputs(names).await {
            Ok(()) => StatusCode::OK.into_response(),
            Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
        }
    }

    /// `POST /test/late`: the body is a time in milliseconds, as the top of this file says.
    async fn late(State(api): State<Arc<Api>>, body: String) -> Response {
        let Some(asks) = &api.clock else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Ok(by) = body.trim().parse::<u64>() else {
            return (
                StatusCode::BAD_REQUEST,
                "the body is a time in milliseconds",
            )
                .into_response();
        };
        match asks.late(Duration::from_millis(by)).await {
            Ok(()) => StatusCode::OK.into_response(),
            Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
        }
    }

    /// `POST /test/samples?time=<ms>`: the body is the samples, as the top of this file says.
    async fn samples(State(api): State<Arc<Api>>, uri: Uri, body: Bytes) -> Response {
        let Some(asks) = &api.clock else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let place = query(&uri, "input=").map(str::parse).transpose();
        let (Some(time), Ok(place)) = (query_time(&uri), place) else {
            return (
                StatusCode::BAD_REQUEST,
                "the query is time=<ms>: the engine time of the first sample in milliseconds, and input=<n>, or no input: the place of the device in the list of /test/inputs, from 1",
            )
                .into_response();
        };
        match asks.samples(time, place, body).await {
            Ok(Ok(())) => StatusCode::OK.into_response(),
            Ok(Err(error)) => (StatusCode::BAD_REQUEST, error.to_string()).into_response(),
            Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
        }
    }

    /// `POST /test/os2l?time=<ms>`: the body is the bytes, as the top of this file says.
    async fn os2l(State(api): State<Arc<Api>>, uri: Uri, body: Bytes) -> Response {
        let Some(asks) = &api.clock else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Some(time) = query_time(&uri) else {
            return (
                StatusCode::BAD_REQUEST,
                "the query is time=<ms>: the engine time at which the bytes arrive in milliseconds",
            )
                .into_response();
        };
        match asks.os2l(time, body).await {
            Ok(()) => StatusCode::OK.into_response(),
            Err(error) => (StatusCode::INTERNAL_SERVER_ERROR, error.to_string()).into_response(),
        }
    }

    /// An engine time in nanoseconds: `time` of the query, in milliseconds.
    fn query_time(uri: &Uri) -> Option<i64> {
        let time = query(uri, "time=")?.parse::<f64>().ok()?;
        let nanos = (time * 1e6).round();
        (nanos.abs() < i64::MAX as f64).then_some(nanos as i64)
    }

    /// The beats of the body of `POST /test/beats`, or `None` when one is not a beat.
    fn heard(body: &str) -> Option<Vec<SourceBeat>> {
        let serde_json::Value::Array(beats) = serde_json::from_str(body).ok()? else {
            return None;
        };
        beats
            .iter()
            .map(|beat| {
                let source: TempoSource =
                    serde_json::from_value(beat.get("source")?.clone()).ok()?;
                let nanos = (beat.get("time")?.as_f64()? * 1e6).round();
                let time = (nanos.abs() < i64::MAX as f64).then_some(nanos as i64)?;
                let milli = |bpm: &serde_json::Value| Some((bpm.as_f64()? * 1000.0).round() as u32);
                if let Some(tempo) = beat.get("tempo") {
                    return SourceBeat::song(source, time, milli(tempo)?);
                }
                let bpm = beat.get("bpm")?;
                let milli_bpm = if bpm.is_null() {
                    None
                } else {
                    Some(milli(bpm)?)
                };
                let pos = match beat.get("pos") {
                    None | Some(serde_json::Value::Null) => None,
                    Some(pos) => Some(pos.as_i64()?),
                };
                let change = match beat.get("change") {
                    None => false,
                    Some(change) => change.as_bool()?,
                };
                Some(SourceBeat::new(source, time, milli_bpm)?.in_song(pos, change))
            })
            .collect()
    }

    /// The number of `output` as a client counts.
    fn number(output: OutputNumber) -> u8 {
        u8::try_from(output.slot() + 1).unwrap_or(u8::MAX)
    }

    fn nanos(time: Duration) -> i64 {
        i64::try_from(time.as_nanos()).unwrap_or(i64::MAX)
    }

    fn milliseconds(time: Duration) -> f64 {
        time.as_secs_f64() * 1000.0
    }
}

#[cfg(not(debug_assertions))]
mod off {
    use crate::{Api, Reading, Sources};
    use axum::Router;
    use engine::{Engine, ProjectView, Snapshot, TickFailed};
    use std::sync::Arc;

    /// A release build has no virtual time.
    pub enum Virtual {}

    pub(crate) enum Ask {}

    pub(crate) enum Asks {}

    pub(crate) enum Ticking {}

    impl Virtual {
        pub(crate) fn parts(self, _: &Sources) -> (Ticking, Asks) {
            match self {}
        }
    }

    impl Asks {
        pub(crate) async fn frame(&self) {
            match *self {}
        }
    }

    impl Ticking {
        pub(crate) fn fresh<'e>(
            &mut self,
            _: &'e mut Engine,
            _: &ProjectView,
        ) -> Result<&'e Snapshot, TickFailed> {
            match *self {}
        }
    }

    pub(crate) async fn asked(_: &mut Option<Ticking>) -> Ask {
        std::future::pending().await
    }

    pub(crate) async fn answer(_: &mut Option<Ticking>, ask: Ask, _: &mut Reading) {
        match ask {}
    }

    pub(crate) fn routes(routes: Router<Arc<Api>>, _: bool) -> Router<Arc<Api>> {
        routes
    }
}
