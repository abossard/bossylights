# Bossylights: what works, with proof

`main` at `887606ca`. Each test in the proof table passed in [this run](https://github.com/abossard/bossylights/actions/runs/47202587438).

18 tests of this page are proven, by [the plant run](https://github.com/abossard/bossylights/actions/runs/47048669909) at `0bf2a9c7`. A proven test passed first, and then failed when an adapter sent wrong bytes on purpose. So the test reads the bytes on the wire. It does not show that each claim of its row is checked in bytes.

## Proof table

91 rows: 23 with an end-to-end test, 18 with only a test of the control, 50 with no test. 8 rows have a proven test. Real light: 0 rows tried, 0 trials are stale.

Real light: tell the lead which row you tried and what you saw. The lead writes your words with `npm run tried`. A trial is stale when a test file of its row changed after it. A change in a helper file that tests share does not make it stale.

| Row | What the owner gets | Engine: a command to bytes | App: a press in the window | Controls: a control alone, no engine | Real light: the owner tried it |
|---|---|---|---|---|---|
| r-first60 | A press on a pad changes the real lights at once | no test | 2 tests, 2 proven: a saved pad follows the engine through held Enter, cancelled flashes and reconnect (seen red at 0bf2a9c7); a refused press is shown, and a health push cannot take the next flash's Started reply (seen red at 0bf2a9c7) | 3 tests, not proven | never |
| r-visible | State is always visible | no test | 3 tests, 0 proven: shows connected for the test engine (no plant turned it red); shows disconnected for an address with no engine (no plant turned it red); shows other version for an engine that speaks another API version (no plant turned it red) | 39 tests, not proven | never |
| r-layers | Simple by default, expert on request | no test | no test | no test | never |
| r-words | Plain words | no test | no test | 1 test, not proven | never |
| r-nomemory | Never remember a number | no test | no test | 4 tests, not proven | never |
| r-rt | Output never glitches | no test | no test | no test | never |
| r-headless | One engine, one API, no UI inside | 1 test, 0 proven: a_client_reads_back_what_a_light_holds_after_each_set_and_release (not run under the plants yet) | no test | no test | never |
| r-tests | Every feature has an end-to-end test | no test | no test | no test | never |
| r-license | Fully open source | no test | no test | no test | never |
| r-crossplat | macOS first, others possible | no test | no test | no test | never |
| r-ci | Signed Mac build on every commit | no test | no test | no test | never |
| r-laser-safe | Laser safety defaults | no test | no test | no test | never |
| r-outlive | The lights stay on when the window closes or the app is killed | no test | 3 tests, 3 proven: kill the shell: the engine keeps sending, a new shell adopts it and the frame count goes on (seen red at 0bf2a9c7); close the window: the engine started by the shell keeps sending its DDP bytes (seen red at 0bf2a9c7); close the window: the engine adopted keeps sending its DDP bytes (seen red at 0bf2a9c7) | no test | never |
| r-offline | The app works with no internet | no test | 2 tests, 0 proven: the app loads Archivo from its own files, nothing from off the machine (no plant turned it red); the app loads Big Shoulders Display from its own files, nothing from off the machine (no plant turned it red) | 4 tests, not proven | never |
| r-catalog | You see and rate each control in the catalog before a screen uses it | no test | no test | 23 tests, not proven | never |
| r-why | A control that is off, or an entry that the desk refuses, says why | no test | 1 test, 1 proven: #432 an off Blackout and an off pad keep the focus, say why and send nothing (seen red at 0bf2a9c7) | 85 tests, not proven | never |
| r-access | You can use every control with the keyboard alone or with a finger | no test | no test | 38 tests, not proven | never |
| r-steady | Nothing jumps and nothing is cut | no test | no test | 39 tests, not proven | never |
| f-engine | DMX engine | 12 tests, 0 proven: master_scales_only_what_follows_it (not run under the plants yet); a_sixteen_bit_dimmer_is_won_as_one_word_in_both_orders (not run under the plants yet); a_message_of_1_mib_is_read_and_the_connection_stays (not run under the plants yet); a_message_above_1_mib_closes_its_connection_with_1009 (not run under the plants yet); the_largest_valid_command_is_answered (not run under the plants yet); a_frame_above_1_mib_with_its_payload_gets_no_reply (not run under the plants yet); a_frame_header_above_1_mib_closes_at_once (not run under the plants yet); a_protocol_error_or_a_dropped_client_ends_with_no_close_frame (not run under the plants yet); a_connection_closed_for_size_lets_go_what_it_held (not run under the plants yet); a_press_of_another_connection_goes_on_while_a_message_above_1_mib_comes (not run under the plants yet); each_gobo_wheel_wins_on_its_own (not run under the plants yet); press_41_behind_a_held_output_open_reaches_the_output_while_the_open_waits (not run under the plants yet) | no test | no test | never |
| f-project | Project file with autosave and resume. Readable, friendly to git. | 1 test, 0 proven: the_night_and_its_replay_reach_each_outputs_first_due_frame (not run under the plants yet) | 2 tests, 2 proven: save trouble and recovery follow the running show in both windows (seen red at 0bf2a9c7); the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show (seen red at 0bf2a9c7) | 2 tests, not proven | never |
| f-undo | Undo for everything. QLC+ v5 has it in parts (Tardis), with gaps in the Virtual Console editor. | no test | no test | 5 tests, not proven | never |
| f-qxw | Import QLC+ workspaces: patch, functions, Virtual Console. Later (map #88); the first show is hand-written in the Bossylights format. | no test | no test | no test | never |
| f-shell | The app: one window and one engine. It starts its engine or finds the one that runs, and says which. A second start opens no second window. | no test | 7 tests, 2 proven: the window shows the engine on the test port (no plant turned it red); a second shell for the same engine opens no window and stops nothing (no plant turned it red); another engine version on the port: the shell says so and starts its engine once the port is free (seen red at 0bf2a9c7); something that is not Bossylights on the port: the shell says so and starts its engine once the port is free (seen red at 0bf2a9c7); an engine of its own that ends at start: the shell does not say the window talks to it (no plant turned it red); a window the tests start: hidden, focus false (no plant turned it red); a window a person starts: visible, focus true (no plant turned it red) | 8 tests, not proven | never |
| f-fixlib | Fixture library | 4 tests, 0 proven: a_falling_dimmer_is_0_at_full_and_255_at_none (not run under the plants yet); a_brightness_never_moves_fog_or_haze (not run under the plants yet); a_master_dimmer_is_the_only_dimming_of_cells_without_one (not run under the plants yet); a_master_dimmer_beside_head_dimmers_rests_open (not run under the plants yet) | no test | no test | never |
| f-patch | Patch: fixture, mode, universe, address. Multi-head and pixel fixtures. | 2 tests, 0 proven: a_dimmer_two_heads_name_is_the_fixtures_own_light_and_nothing_overlaps_it (not run under the plants yet); a_patch_and_the_outputs_never_leave_a_fixture_over_universes_no_output_streams (not run under the plants yet) | no test | 11 tests, not proven | never |
| f-autopatch | Guided patch: free address proposal, DIP switch or display value, flash to confirm. QLC+ has a Stage Wizard as a starting point. | no test | no test | no test | never |
| f-groups | Groups and the rig map. Fixtures and heads on a grid, used by effects and selection. | no test | no test | no test | never |
| f-remap | Move a show to another rig. | no test | no test | no test | never |
| f-fixeditor | Fixture editor. | no test | no test | no test | never |
| f-rdm | RDM discovery. QLC+ has the plumbing in Art-Net and DMX USB but no v5 screen. | no test | no test | no test | never |
| f-usbdmx | USB DMX: Enttec Open, Pro and Pro Mk2, DMXKing UltraPro, Eurolite Pro, DMX4ALL, Vince, NanoDMX, generic FTDI. No driver install. | 22 tests, 0 proven: two_outputs_open_one_adapter_side_by_side (not run under the plants yet); unplugged_it_reconnects_and_runs_again_by_itself (not run under the plants yet); an_adapter_plugged_in_after_its_output_was_set_is_not_found_then_runs (not run under the plants yet); a_dmx_usb_pro_output_is_set_again_replaced_and_moved_through_send (not run under the plants yet); a_removed_dmx_usb_pro_output_frees_its_port_without_another_command (not run under the plants yet); usb_dmx_refuses_a_rate_above_44 (not run under the plants yet); an_output_set_again_counts_what_its_new_widget_answered (not run under the plants yet); adapter_found_names_the_usb_id_and_the_answer_of_the_widget (not run under the plants yet); dmx_out_sends_each_channel_at_0_and_counts_the_frames (not run under the plants yet); a_light_with_a_dimmer_only_answers (not run under the plants yet); a_light_whose_shutter_is_closed_at_0_answers_with_its_shutter_at_rest (not run under the plants yet); a_light_with_a_16_bit_dimmer_answers_with_both_bytes (not run under the plants yet); a_light_with_rgb_only_answers_white (not run under the plants yet); a_light_with_a_dimmer_and_rgb_answers_white (not run under the plants yet); a_light_with_four_cells_answers_with_each_cell (not run under the plants yet); a_light_answers_in_the_universe_of_output_1 (not run under the plants yet); a_fog_machine_with_fog_in_the_intensity_group_is_refused (not run under the plants yet); a_fog_machine_with_a_fog_dimmer_preset_is_refused (not run under the plants yet); a_light_is_not_patched_while_blackout_is_on (not run under the plants yet); a_fixture_an_earlier_check_left_is_removed_first (not run under the plants yet); blackout_while_the_light_is_on_ends_the_check (not run under the plants yet); ctrl_c_while_the_light_is_on_makes_it_dark (not run under the plants yet) | no test | no test | never |
| f-artnet | Art-Net and sACN, in and out. | no test | no test | no test | never |
| f-ddp | DDP pixel output with offsets. | 2 tests, 0 proven: the_last_pixel_an_rgb_output_sends_is_patched_and_lit_one_channel_over_is_refused (not run under the plants yet); a_strip_of_300_rgbw_pixels_on_universes_1_to_3_pixel_171_green_sends_0_255_0_0 (not run under the plants yet) | 2 tests, 2 proven: channel 1 set through the API goes out as DDP and the page says where the output sends (seen red at 0bf2a9c7); channel 2 set through the API goes out as DDP and the page says where the output sends (seen red at 0bf2a9c7) | no test | never |
| f-health | Output health: the desk says when an output is lost, late or back, with the numbers (lateness, press to light, drops). | 18 tests, 0 proven: the_new_run_shows_how_late_its_held_frames_were (not run under the plants yet); t9_counts_its_own_outputs_old_frames_before_any_other (not run under the plants yet); the_old_runs_counters_end_at_the_last_snapshot_before_t9 (not run under the plants yet); a_failure_returned_before_reroute_is_kept_on_the_same_adapter (not run under the plants yet); health_reports_a_usb_return_even_if_the_reader_missed_the_rerouted_outage (not run under the plants yet); frames_2_ms_late_warn_once_at_the_second_bad_window_then_recover_once_on_time (not run under the plants yet); a_row_names_what_follows_its_handoff_for_its_kind_and_patched_slots (not run under the plants yet); a_widget_that_answers_has_its_own_break_mark_and_rate_in_its_row (not run under the plants yet); a_row_of_a_device_brought_by_a_test_names_its_one_part_not_known (not run under the plants yet); a_press_1_ms_before_a_deadline_served_2_ms_after_is_in_the_first_eligible_frame_and_its_window (not run under the plants yet); a_device_that_fails_then_takes_frames_is_lost_once_then_back_once (not run under the plants yet); a_query_keeps_pending_events_and_health_waits_500_ms_of_engine_time (not run under the plants yet); first_health_waits_after_a_subscribe_picture_with_an_old_snapshot (not run under the plants yet); an_unchanged_health_revision_is_not_resent_while_frames_keep_arriving (not run under the plants yet); a_loss_at_the_last_grid_time_resets_the_timing_state (not run under the plants yet); an_unavailable_repeat_cannot_confirm_lateness_on_the_wire (not run under the plants yet); a_return_after_the_grid_does_not_warn_at_the_unavailable_endpoint (not run under the plants yet); a_fresh_engine_has_no_health_and_a_slow_socket_counts_what_it_missed_and_stays_open (not run under the plants yet) | no test | 1 test, not proven | never |
| f-reroute | Change or remove an output while the show runs: no frame and no press is lost. A stop during the change is clean. | 22 tests, 0 proven: a_removed_output_and_a_stopping_engine_terminate_every_universe (not run under the plants yet); a_shorter_reused_route_terminates_only_the_universe_it_leaves (not run under the plants yet); another_kind_starts_after_the_old_stream_ended (not run under the plants yet); only_a_served_device_that_did_not_unwind_or_get_replaced_terminates (not run under the plants yet); the_next_open_waits_for_the_previous_cutover_to_be_visible (not run under the plants yet); stop_discards_the_held_frame_and_answers_the_waiting_writer (not run under the plants yet); an_old_retry_in_flight_at_cutover_recovers_the_reused_adapter (not run under the plants yet); a_removal_after_acceptance_cannot_bring_back_the_accepted_lane (not run under the plants yet); a_fresh_adapter_on_the_same_route_waits_for_the_old_frames_and_drain (not run under the plants yet); an_open_begun_before_t9_waits_for_it_or_is_refused (not run under the plants yet); a_pending_explicit_route_streams_no_patched_fixture_until_t9 (not run under the plants yet); a_second_clients_picture_keeps_the_old_run_until_the_reroute_is_accepted (not run under the plants yet); a_single_due_press_queued_before_reroute_reaches_the_old_run (not run under the plants yet); stopping_cancels_a_queued_frame_even_with_a_remove_at_the_next_cutoff (not run under the plants yet); a_stopped_engine_begins_no_switch (not run under the plants yet); finishing_an_open_after_stop_does_not_accept_or_queue_the_route (not run under the plants yet); a_stop_after_the_switch_is_queued_still_answers_stopping (not run under the plants yet); abandoning_an_opening_gives_back_its_place_and_its_slot (not run under the plants yet); abandoning_an_opened_restart_puts_the_output_back (not run under the plants yet); a_stop_before_open_opens_no_device (not run under the plants yet); two_outputs_open_side_by_side (not run under the plants yet); press_41_behind_a_held_output_open_reaches_the_output_while_the_open_waits (not run under the plants yet) | no test | no test | never |
| f-programmer | Select on the rig map, change color, position or beam, see it at once. | 1 test, 0 proven: a_grab_holds_until_its_end_or_release_on_dmx (not run under the plants yet) | no test | no test | never |
| f-palettes | Palettes: dimmer, color, pan, tilt, position, shutter, gobo, zoom. Linked, not copied. | 1 test, 0 proven: group_reorder_and_palette_edits_reach_a_wave_and_a_playing_sequence (not run under the plants yet) | no test | no test | never |
| f-looks | Looks (QLC+ scenes) with fade times. | 2 tests, 0 proven: mover_properties_reach_their_channels_at_address_1 (not run under the plants yet); a_gobo_cuts_to_its_slot_and_a_colour_not_on_the_wheel_is_refused (not run under the plants yet) | no test | 1 test, not proven | never |
| f-fx | Effects across a group | 4 tests, 0 proven: a_grid_with_a_spare_place_takes_its_heads_row_by_row (not run under the plants yet); matrix_columns_follow_head_order_at_beat_tempo_and_wrap_boundaries (not run under the plants yet); one_beat_wave_rounds_exact_swatch_midpoints_on_dmx (not run under the plants yet); one_beat_wave_rounds_both_channels_up_at_an_exact_midpoint (not run under the plants yet) | no test | no test | never |
| f-matrix | Pixel matrix effects. QLC+ ships 61 scripts. | no test | no test | no test | never |
| f-huematrix | Audio-reactive color scripts: the 72 HUE Matrix scripts ported from LedFx. | no test | no test | no test | never |
| f-genlooks | Looks generated per fixture type. Grows out of the fixture page engine. | no test | no test | no test | never |
| f-tracking | Tracking cue lists with per-fixture timing. | no test | no test | no test | never |
| f-tempo | One tempo: tap, audio beat, MIDI clock, OS2L, Art-Net, sACN, OSC beat hooks, DJ software. | no test | no test | 4 tests, not proven | never |
| f-chaser | Chasers and sequences. Step timing default, common or per step. | 1 test, 0 proven: a_once_sequence_keeps_the_left_limit_of_its_fade_into_a_wave (not run under the plants yet) | no test | 3 tests, not proven | never |
| f-cuelist | Cue lists: go, back, crossfade. | no test | no test | no test | never |
| f-collection | Collections. | no test | no test | no test | never |
| f-playbacks | Layers: base, override, flash. From the LTP mix layers built for DJ sets. | 4 tests, 0 proven: a_sequence_item_that_leaves_a_light_out_reveals_the_autopilot_under_it (not run under the plants yet); brightness_on_a_dimmerless_par_is_baked_into_its_colour (not run under the plants yet); a_stopped_show_stays_or_reveals_per_channel_and_a_kept_play_is_released (not run under the plants yet); rank_stop_and_release_decide_each_light_on_dmx (not run under the plants yet) | no test | 1 test, not proven | never |
| f-quantize | Launch on the beat or bar. | no test | no test | no test | never |
| f-speed | Live speed and fade control with presets and multipliers. | no test | no test | 1 test, not proven | never |
| f-vc | Build your own surface: pages, frames, solo frames, collapse, enable. | no test | no test | no test | never |
| f-vc-widgets | Widgets | no test | no test | 10 tests, not proven | never |
| f-vc-edit | Comfortable editing: outline, grid layout, arrange, snap, multi-select, smooth trackpad. | no test | no test | no test | never |
| f-autosurface | Surface generated from the rig. The page planner. | no test | no test | no test | never |
| f-kiosk | Show mode that locks the surface. | no test | no test | no test | never |
| f-flow | Flow Console. | no test | no test | no test | never |
| f-midi | MIDI in with learn, auto-connect. | no test | no test | 16 tests, not proven | never |
| f-feedback | Pads mirror the screen: color, flash, pulse, beat LED. | no test | no test | no test | never |
| f-ctrl-pages | Controller pages: a controller switches between pages, each with its own mapping and its own pad colours (owner, 2026-11-19). | no test | no test | no test | never |
| f-profiles | Controller profiles. QLC+ ships 41, including Launchpad, Launchpad MK2, Mini MK3, Pro, APC20, APC40, APC mini and mk2. | no test | no test | no test | never |
| f-osc | OSC in and out with feedback, published over OSCQuery. | no test | no test | 2 tests, not proven | never |
| f-web | Tablet and phone remote. | no test | no test | no test | never |
| f-hid | Keyboard, HID, gamepads. | no test | no test | 1 test, not proven | never |
| f-audioin | Audio in: BPM, beat phase, band levels. Audio profiles from the fork. Levels over OSC from Synesthesia or Magic. | no test | no test | no test | never |
| f-analysis | Song analysis: beat grid, the five section labels, drops, energy, confidence. Must not exhaust memory (the EDMFormer run crashed the Mac). | no test | no test | no test | never |
| f-vdj | VirtualDJ link: OS2L with Bonjour, VDJ Bridge telemetry, OSC. Looks follow the play position literally. | no test | no test | 5 tests, not proven | never |
| f-timeline | Show timeline with waveform, tracks, audio. | no test | no test | 4 tests, not proven | never |
| f-record | Record what you busk into command tracks. | no test | no test | 14 tests, not proven | never |
| f-timecode | Follow MIDI timecode, LTC, Art-Net timecode, DJ deck position. | no test | no test | no test | never |
| f-songdir | Song Director: one block per analysed section. | no test | no test | 1 test, not proven | never |
| f-djset | DJ set shows: a recorded set with one nested show per song. | no test | no test | no test | never |
| f-djperform | DJ Perform: one show per song, decks mixed by weight. | no test | no test | no test | never |
| f-autopilot | Autopilot that yields when you grab a control. | no test | no test | no test | never |
| f-neverdark | Beat-synced fallback when nothing is programmed. | no test | no test | no test | never |
| f-link | Ableton Link. | no test | no test | no test | never |
| f-av | Audio and video playback. | no test | no test | no test | never |
| f-2d | 2D rig view with live output. | no test | no test | no test | never |
| f-blind | Preview-only mode. | no test | no test | no test | never |
| f-monitor | DMX monitor and channel tester (Simple Desk). | no test | no test | 2 tests, not proven | never |
| f-trace | Trace: one log file for each session says each press, each Blackout and what each output did. | no test | 1 test, 1 proven: the trace writes a pad press, Blackout and an output that goes away, in this order (seen red at 0bf2a9c7) | no test | never |
| f-3d | 3D preview with beams. | no test | no test | no test | never |
| f-demo | Opens on an example setup of the owner's rig: real fixtures, a real show file in the Bossylights format, real looks, nothing playing. Nothing is a demo or a mock. | no test | no test | no test | never |
| f-golive | Connect your lights, then LIVE. Lights follow the app at once. The LIVE switch starts the night: DJ link, recording, autopilot, lock. There is no preview mode. | no test | no test | 9 tests, not proven | never |
| f-panic | Blackout, panic and "surprise me". | 2 tests, 0 proven: blackout_moves_only_the_channels_its_rules_name (not run under the plants yet); two_hands_hold_blackout_until_both_let_go (not run under the plants yet) | 6 tests, 5 proven: a tapped Blackout stays dark after the window closes until a long release, including after a cancelled press (seen red at 0bf2a9c7); one Enter press or a held Enter toggles focused Blackout exactly once (seen red at 0bf2a9c7); Blackout releases each held input once when the window reports blur (seen red at 0bf2a9c7); Blackout releases each held input once when the window reports hidden (seen red at 0bf2a9c7); Space, the pointer and another desk each keep Blackout dark until their own release (seen red at 0bf2a9c7); a cancelled touch on Blackout or a pad is no press: nothing latches (no plant turned it red) | 4 tests, not proven | never |
| t-laser-id | Identify the laser and its inputs. | no test | no test | no test | never |
| f-laser-dmx | Laser as a DMX fixture. | no test | no test | no test | never |
| f-laser-dac | DAC output: Helios, Ether Dream, IDN, LaserCube. | no test | no test | no test | never |
| f-laser-gen | Shapes and ILD frames as looks, one zone with keystone per projector. | no test | no test | no test | never |
| f-mcp | MCP server. The fork registers 105 tools and 3 prompts: query and patch, functions, shows, I/O, channels, stage, live control, Virtual Console, workspace, palettes, input profiles, timing diagnostics. | no test | no test | no test | never |
| f-cli | Checks and repairs as tested commands. | no test | no test | no test | never |
| f-script | Scripting and plugins. | no test | no test | no test | never |

## Rules of `AGENTS.md`

15 rules: 12 with a check, 3 with no check.

A person writes each row. A script checks that the rule is in `AGENTS.md` letter for letter, that each check is a file in git, and that `npm test` runs its suite. It cannot check that the file runs in that suite, or that the check enforces its rule: the break in the column "Seen red with" is the evidence for both.

| Rule of `AGENTS.md` | Check | Seen red with | Not covered |
|---|---|---|---|
| Code: `docs/coding.md`, read before writing or reviewing code. Allowed edges: `scripts/layers.mjs`; a new crate or ui file goes there first. | `Cargo.toml`, `crates/rig/src/lib.rs`, `ui/.oxlintrc.json`, `scripts/check-layers.mjs` | a struct with 4 `bool` (the lints of the workspace); an `unwrap()` in `rig` (the lints at the top of its `lib.rs`); a `fetch(` in a view; a crate and a ui file that are not on the list | that the doc was read. "Tests are tables" has no lint. A new file in a listed ui folder (`kit/`, `controls/`, `catalog/`) needs no line |
| One engine, one API, no UI in the engine. The engine is its own process and outlives the window. | `crates/engine-server/tests/process.rs`, `scripts/check-layers.mjs` | an engine that takes no port lock; `engine-server` with a dependency on `shell` | "one API". A UI crate from outside the workspace (`tauri`) in `engine-server`. "The engine outlives the window": `e2e/shell.spec.ts` was read, not seen red |
| The output thread never blocks, locks or allocates, and runs real-time. A press is in the very next frame. Each output has its own rate (`docs/design/theory.md`). | `crates/engine/clippy.toml`, `crates/engine/tests/no_alloc.rs`, `crates/engine/tests/channel_core.rs`, `crates/engine-core/tests/unit/engine.rs` | a `std::sync::Mutex` and a `Vec::with_capacity` in the tick loop; a frame made before the commands of its wake; each output served when one is due | "runs real-time": `crates/rt-thread/tests/spawn.rs` stays green when no thread asks for real-time. A `sleep` or a lock of another crate in the tick loop. A press: the two plants changed the order inside a wake and left the last command of a wake in the queue; the tests hold raw levels and Blackout only |
| Apache-2.0 only: no GPL or AGPL code or dependencies. Ideas from BlinderKitten, Chataigne and Mizer are fine, their code is not. | `scripts/check-licences.mjs` | a GPL licence on a crate and on an npm package | copied source code, also of BlinderKitten, Chataigne and Mizer. A GPL crate from crates.io was not planted |
| Words: looks, pads in the default view. Desk words: Playback, Patch, Show file, Looks, Tempo. A song has one show. QLC+ head = cell (`GLOSSARY.md`). | no check | | all of it |
| Who wins between two values for one channel is decided only in the Mixer table (`docs/design/who-wins.md`). | no check | | that the Mixer table is the only place that decides |
| The engine is a channel manager: channels, their metadata and types, compound types in the API (X/Y, RGB, CMYK, RGBW). Never a "light". 1 byte per channel; coarse and fine move as one 16-bit value. Fixtures are data, no shape assumed (#239). | `crates/rig/tests/library.rs`, `crates/engine-core/src/mix.rs`, `crates/rig/tests/channels.rs` | a rig that joins no coarse and fine pair; a fine byte that is never written; RGB taken in file order; each cell taken as cell 0 | never a "light": `engine_core::Light` exists, and no check reads the name. Compound types in the API |
| Outputs are adapters over one channel space: DMX USB, Art-Net, sACN as 512-slot universes, DDP as one stream. | `scripts/check-names.mjs` | a function `ddp_frame` in the engine | `artnet` and `sacn` in a name pass: the list comes from `OutputKind`. "One channel space" |
| Every control comes from fixture metadata (colour picker, X/Y pad, named ranges as buttons, faders); never a raw number only. | `crates/rig/tests/range_controls.rs`, `crates/engine-server/src/controls/tests.rs` | a rig that makes no button for a named range; a `Controls` reply that leaves out each slot | a control in the window that is only a raw number |
| Nothing mocked, demo or half-working is reachable in the app. | `scripts/check-release-shell.mjs` | the debug hook `BOSSYLIGHTS_HIDDEN_WINDOW` open in the release shell | a new hook, mock data or a demo control: the check knows 9 names |
| Identify only, no Test output. Haze, strobe, sound and macro channels move only when a look or a hand sets them. | `ui/src/controls.test.mjs`, `crates/fixture-library/tests/channels.rs`, `crates/rig/tests/library.rs` | a command `TestOutput`; a strobe channel that is not guarded; a strobe channel that follows Master and Blackout | a test command with another name. The value that the tick sends to such a channel (#522) |
| No invalid project state: refuse the command, and a later command that would break it. Never allow and flag. | `crates/engine-server/tests/admit.rs`, `crates/show-file/tests/file.rs` | a look that keeps a group which does not compile; a show file read that leaves out a refused group | the play guard of a patch change. "Never allow and flag" |
| Machine load is normal: never hold, delay or stop work because of it. | `scripts/check-timing.mjs` | a test that asserts a time under 500 ms | a time limit in a constant that a later statement compares with `elapsed()`. Product code that holds work under load |
| A map item (issue labelled `map`) becomes buildable as a spec, then `ready-for-agent` tickets naming it as parent. | no check | | all of it |
| `proof/tried.json` holds the owner's own words only: an entry comes from a `verified_human` answer, by `npm run tried`, alone in its pull request. | `scripts/check-tried.mjs` | a commit that changes `proof/tried.json` and one more file; an entry of a row that the list does not hold | that the words are the owner's: each agent uses the owner's GitHub account. That the commit of the entry is the one that the owner ran |

## Pictures of the app tests

Pictures of `main` at `887606ca`. The files are in the artifact `proof-screenshots` of [the run that made them](https://github.com/abossard/bossylights/actions/runs/47202587438).

25 of 29 app tests have a picture, 1 has a text. A picture shows the page in Chromium at the end of the test, or the app window on the Linux runner before the test stops the app.

| App test | Rows | Picture |
|---|---|---|
| e2e/live-press.spec.ts: a tapped Blackout stays dark after the window closes until a long release, including after a cancelled press | f-panic | `live-press-a-tapped-Blacko-34f46-ing-after-a-cancelled-press/test-finished-1.png` |
| e2e/live-press.spec.ts: one Enter press or a held Enter toggles focused Blackout exactly once | f-panic | `live-press-one-Enter-press-ab460-cused-Blackout-exactly-once/test-finished-1.png` |
| e2e/live-press.spec.ts: Blackout releases each held input once when the window reports blur | f-panic | `live-press-Blackout-releas-0d4aa-hen-the-window-reports-blur/test-finished-1.png` |
| e2e/live-press.spec.ts: Blackout releases each held input once when the window reports hidden | f-panic | `live-press-Blackout-releas-a39b7-n-the-window-reports-hidden/test-finished-1.png` |
| e2e/live-press.spec.ts: Space, the pointer and another desk each keep Blackout dark until their own release | f-panic | `live-press-Space-the-point-67504-ark-until-their-own-release/test-finished-2.png`<br/>`live-press-Space-the-point-67504-ark-until-their-own-release/test-finished-1.png` |
| e2e/live-press.spec.ts: a saved pad follows the engine through held Enter, cancelled flashes and reconnect | r-first60 | `live-press-a-saved-pad-fol-a7dc7-elled-flashes-and-reconnect/test-finished-2.png`<br/>`live-press-a-saved-pad-fol-a7dc7-elled-flashes-and-reconnect/test-finished-1.png` |
| e2e/live-press.spec.ts: a refused press is shown, and a health push cannot take the next flash's Started reply | r-first60 | `live-press-a-refused-press-1ab1b--next-flash-s-Started-reply/test-finished-1.png` |
| e2e/live-press.spec.ts: #432 an off Blackout and an off pad keep the focus, say why and send nothing | r-why | `live-press--432-an-off-Bla-b82f3-us-say-why-and-send-nothing/test-finished-1.png` |
| e2e/press.spec.ts: a cancelled touch on Blackout or a pad is no press: nothing latches | f-panic | `press-a-cancelled-touch-on-d794b-is-no-press-nothing-latches/test-finished-1.png` |
| e2e/status.spec.ts: channel 1 set through the API goes out as DDP and the page says where the output sends | f-ddp | `status-channel-1-set-throu-b4594-says-where-the-output-sends/test-finished-1.png` |
| e2e/status.spec.ts: channel 2 set through the API goes out as DDP and the page says where the output sends | f-ddp | `status-channel-2-set-throu-58606-says-where-the-output-sends/test-finished-1.png` |
| e2e/status.spec.ts: shows connected for the test engine | r-visible | `status-shows-connected-for-the-test-engine/test-finished-1.png` |
| e2e/status.spec.ts: shows disconnected for an address with no engine | r-visible | `status-shows-disconnected-for-an-address-with-no-engine/test-finished-1.png` |
| e2e/status.spec.ts: shows other version for an engine that speaks another API version | r-visible | `status-shows-other-version-e409d--speaks-another-API-version/test-finished-1.png` |
| e2e/status.spec.ts: the app loads Archivo from its own files, nothing from off the machine | r-offline | `status-the-app-loads-Archi-ef3f8-othing-from-off-the-machine/test-finished-1.png` |
| e2e/status.spec.ts: the app loads Big Shoulders Display from its own files, nothing from off the machine | r-offline | `status-the-app-loads-Big-S-3c1f5-othing-from-off-the-machine/test-finished-1.png` |
| e2e/trace.spec.ts: the trace writes a pad press, Blackout and an output that goes away, in this order | f-trace | text: [evidence/e2e-trace.spec.ts-the-trace-writes-a-pad-press-blackout-and-an-output-that-goes-away-in-this-order.txt](evidence/e2e-trace.spec.ts-the-trace-writes-a-pad-press-blackout-and-an-output-that-goes-away-in-this-order.txt) |
| e2e/shell.spec.ts: save trouble and recovery follow the running show in both windows | f-project | `shell/shell-save-trouble-and-rec-2433a-unning-show-in-both-windows/test-finished-1.png`<br/>`shell/shell-save-trouble-and-rec-2433a-unning-show-in-both-windows/test-finished-2.png` |
| e2e/shell.spec.ts: kill the shell: the engine keeps sending, a new shell adopts it and the frame count goes on | r-outlive | `shell/shell-kill-the-shell-the-e-fbcf6-and-the-frame-count-goes-on/attachments/screenshot-eb5220af507ba4072608ac2bbba48ea3fd5e8e38.png`<br/>`shell/shell-kill-the-shell-the-e-fbcf6-and-the-frame-count-goes-on/attachments/screenshot-7ccc9b633467b4337d24980a118ea79b2eed8239.png` |
| e2e/shell.spec.ts: the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show | f-project | `shell/shell-the-engine-the-shell-131e3-iverse-5-and-keeps-the-show/attachments/screenshot-688d17047bfc9c1d093aa55108ec46fe4c7b8492.png`<br/>`shell/shell-the-engine-the-shell-131e3-iverse-5-and-keeps-the-show/attachments/screenshot-85afb1c77d8814eec161955f7940a4e0db7b5465.png` |
| e2e/shell.spec.ts: close the window: the engine started by the shell keeps sending its DDP bytes | r-outlive | none: the test closes the window |
| e2e/shell.spec.ts: close the window: the engine adopted keeps sending its DDP bytes | r-outlive | none: the test closes the window |
| e2e/shell.spec.ts: the window shows the engine on the test port | f-shell | `shell/shell-the-window-shows-the-engine-on-the-test-port/attachments/screenshot-3f957666901cb8b4d5ff7cb686aa7979c69d48d6.png` |
| e2e/shell.spec.ts: a second shell for the same engine opens no window and stops nothing | f-shell | `shell/shell-a-second-shell-for-t-2e020-no-window-and-stops-nothing/attachments/screenshot-540ae222f108e4344c99492aefea4aea5b6eac0a.png` |
| e2e/shell.spec.ts: another engine version on the port: the shell says so and starts its engine once the port is free | f-shell | `shell/shell-another-engine-versi-51056-ngine-once-the-port-is-free/attachments/screenshot-f89f91868a68f7d6c47f6da802b9992f10945441.png` |
| e2e/shell.spec.ts: something that is not Bossylights on the port: the shell says so and starts its engine once the port is free | f-shell | `shell/shell-something-that-is-no-837ce-ngine-once-the-port-is-free/attachments/screenshot-59cde2fd3ce4f23ad85768ee921d4a47c95ac019.png` |
| e2e/shell.spec.ts: an engine of its own that ends at start: the shell does not say the window talks to it | f-shell | `shell/shell-an-engine-of-its-own-f2321--say-the-window-talks-to-it/attachments/screenshot-a02014a8e641f0e9766d34e18cad7388b7a9f7ec.png` |
| e2e/shell.spec.ts: a window the tests start: hidden, focus false | f-shell | none: the window of this test is hidden |
| e2e/shell.spec.ts: a window a person starts: visible, focus true | f-shell | `shell/shell-a-window-a-person-starts-visible-focus-true/attachments/screenshot-33b508a1a39448465f761109ec125c5e13882689.png` |

### Text of e2e/trace.spec.ts: the trace writes a pad press, Blackout and an output that goes away, in this order

The first lines of [evidence/e2e-trace.spec.ts-the-trace-writes-a-pad-press-blackout-and-an-output-that-goes-away-in-this-order.txt](evidence/e2e-trace.spec.ts-the-trace-writes-a-pad-press-blackout-and-an-output-that-goes-away-in-this-order.txt):

```text
21:14:09.447 frame=- note this trace is a client of the engine. It sees changes of state, not the commands or refusals of other clients, not each frame (about 11 ms merge). No Mixer bytes: they come with #510
21:14:09.496 frame=232 start engine=127.0.0.1:41833 api=17 utc=+00:00
21:14:09.496 frame=232 blackout off
21:14:09.496 frame=232 latch off holders=0
21:14:09.496 frame=232 master 255
21:14:09.496 frame=232 patch 1 added name="Pixel" at=u2/1
21:14:09.496 frame=232 patch 2 added name="Hazer" at=u2/5
21:14:09.496 frame=232 show None
21:14:09.496 frame=232 output 14 added kind=Ddp(address=127.0.0.1:36931,color=Rgb) universes=2+1
21:14:09.496 frame=232 output 14 status=Running rate=30 accepted=2 dropped=0 failed=0
21:14:09.496 frame=232 held u2 1=200 4=91
21:14:09.538 frame=234 patch 3 added name="Trace pixel" at=u4/1
21:14:09.538 frame=234 output 13 added kind=Ddp(address=127.0.0.1:47332,color=Rgb) universes=4+1
21:14:09.538 frame=234 output 13 status=NotFound rate=30 accepted=0 dropped=0 failed=0
21:14:09.573 frame=235 look 13 saved name="Trace red"
```

16 more lines are in the file.
