The operator selects what a session writes about itself: nothing, metrics, or metrics and traces. (one work item, from APP-BUNDLE)

Use `@SESSION-LOG` on each test.

Give the operator a choice for each session. Start with telemetry off. The other choices are metrics only, or metrics and traces. Add the terms to GLOSSARY.md before the UI. Keep the existing Load counters and GET /load in all modes. When telemetry is off, make no telemetry log or trace records. Start no exporter.

A background task writes a compact log for the session. Use the Rust OpenTelemetry SDK for optional export to an OTLP collector. Send nothing over the network until the operator selects a collector. Include the Load summaries. With traces on, link a press in the UI to the engine command and the first DMX frame that shows its effect. Use a session ID, a monotonic clock and sequence numbers. Omit file paths, song names and recorded audio.

For traces on the audio and DMX threads, write only fixed-size records to preallocated buffers. Never allocate, wait, format text or call the SDK there. When a buffer is full, count the dropped records and continue the show. The app must work without a collector. (owner, 2026-12-20)

Include the playhead error in the session metrics. With tracing on, link the report of a deck to the playhead update and the first DMX frame that uses it. Check those links with the recordings of SONG-FOLLOW. (owner, 2026-12-20, from SONG-FOLLOW-RUN)
