//! Virtual time: a debug build only, with `--clock virtual`. The engine time moves in 2
//! cases only, and stands still between them:
//!
//! | What comes | The engine runs |
//! |---|---|
//! | a command from a client | 1 engine frame at once, and the server publishes its picture directly |
//! | `POST /test/advance`, a time span in milliseconds as its body | each engine frame of the span at full speed, on the schedule of the engine |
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
    use crate::{Api, Reading};
    use axum::Router;
    use axum::extract::State;
    use axum::http::StatusCode;
    use axum::response::{IntoResponse, Response};
    use axum::routing::post;
    use engine::{
        Engine, Event, Open, ProjectView, Sender, Snapshot, TickFailed, Universes, Wakes,
    };
    use engine_core::{Outcome, OutputKind, OutputNumber, Project, ProjectOutput};
    use std::io;
    use std::sync::Arc;
    use std::time::Duration;
    use tokio::sync::{mpsc, oneshot};

    /// An engine in virtual time, before the server takes it ([`crate::serve_on`]).
    pub struct Virtual(Wakes);

    impl Virtual {
        /// Starts the engine in virtual time, its outputs opened for it. No engine frame
        /// comes before the server asks for one.
        pub fn start(universes: Universes) -> io::Result<(Engine, Sender, Self)> {
            Self::start_with(universes, Box::new(outputs::open_virtual))
        }

        /// [`Virtual::start`], with `open` making the devices.
        pub fn start_with(universes: Universes, open: Open) -> io::Result<(Engine, Sender, Self)> {
            let (engine, sender, wakes) = Engine::start_virtual(universes, open)?;
            Ok((engine, sender, Self(wakes)))
        }

        /// The reader's end and the end of the commands and the route.
        pub(crate) fn parts(self) -> (Ticking, Asks) {
            let (asks, asked) = mpsc::unbounded_channel();
            (
                Ticking {
                    wakes: self.0,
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
    }

    /// The reader's end: the engine's wakes and what is asked of them.
    pub(crate) struct Ticking {
        wakes: Wakes,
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

        /// Lets 1 engine frame through, at the time the engine asked for. Returns once
        /// each output wrote each frame that it got. `project` gives the project of the
        /// snapshot of this engine frame: it names the device of each frame.
        fn frame(&mut self, project: impl FnOnce() -> Option<Project>) -> io::Result<()> {
            self.wakes.wake()?;
            self.wakes.written()?;
            let project = project();
            for event in self.wakes.events() {
                match event {
                    Event::Handed { output, due, at } => {
                        let kind = match project.and_then(|project| project.output(output)) {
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

        /// Runs each engine frame due in `span` after the engine time now, then moves the
        /// engine time to the end of the span. Takes each frame's picture, and publishes
        /// the last.
        async fn advance(&mut self, span: Duration, reading: &mut Reading) -> io::Result<Advanced> {
            let end = self.wakes.now().saturating_add(span);
            let mut frames = 0;
            while self.wakes.next_at()? <= end {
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
        }
    }

    /// The debug route of virtual time, when the server has it.
    pub(crate) fn routes(routes: Router<Arc<Api>>, virtual_time: bool) -> Router<Arc<Api>> {
        if virtual_time {
            routes.route("/test/advance", post(advance))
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
        match asks.advance(Duration::from_millis(span)).await {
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

    /// The number of `output` as a client counts.
    fn number(output: OutputNumber) -> u8 {
        u8::try_from(output.slot() + 1).unwrap_or(u8::MAX)
    }

    fn milliseconds(time: Duration) -> f64 {
        time.as_secs_f64() * 1000.0
    }
}

#[cfg(not(debug_assertions))]
mod off {
    use crate::{Api, Reading};
    use axum::Router;
    use engine::{Engine, ProjectView, Snapshot, TickFailed};
    use std::sync::Arc;

    /// A release build has no virtual time.
    pub enum Virtual {}

    pub(crate) enum Ask {}

    pub(crate) enum Asks {}

    pub(crate) enum Ticking {}

    impl Virtual {
        pub(crate) fn parts(self) -> (Ticking, Asks) {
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
