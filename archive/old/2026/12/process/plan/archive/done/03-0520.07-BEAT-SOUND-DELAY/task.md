Measure in real time the delay from a sound to the DMX bytes of the FX step that it gives, and the lag of the beat grid in real time, 2 points that the spike `clock` does not prove (review-5 row 8; FR5, DP5). The delay of the schedule (`PLAN-PARALLEL.md`, section 7, point 5) has no analysis time and no render time. The test plays `click_120` into a loopback input device, selects Audio in the UI, runs an FX that steps on each beat, and writes the delay and the lag of the grid to its report; it asserts no absolute number for time.

With session tracing on, link the input block, beat detection, FX step and first changed DMX frame. Compare the trace with the measured delay from the loopback input to the output. Keep the input and output measurements independent of the exporter. (owner, 2026-12-20)

Done with LONG-RUN, 2026-12-25. The trace of a beat goes from its time in the sound to the first frame with the next beat of the grid. The tool `sound_delay` measures the real delay, and its run on a calm Mac is `@REAL-TIME-RUNS` in SMALL-REST.

Proof: `crates/engine-server/examples/sound_delay.rs`.
