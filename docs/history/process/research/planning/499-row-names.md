# #499 slice 1: the row for each test

Read in `wip-499` at `4fb62333`. Rows: `docs/plan/requirements.md` (12 `r-*`, 68 `f-*`, `t-laser-id`).

| Group | Files | Tests | Note |
|---|---|---|---|
| 1. Playwright, the app (`e2e/`) | 4 | 21 `test(` calls, 28 runs | not 22: `grep -c 'test('` also counts `.test(line)` at `shell.spec.ts:477` |
| 2. Rust scenarios | 21 | 67 | wire 45, reroute 21, performance 1 |
| 3. Playwright, the catalog | 1 | 119 `test(` calls | more than 40: a rule, no map |

## Summary: tests for each row

| Row | Engine tests | App tests |
|---|---|---|
| r-first60 | 0 | 2 |
| r-visible | 0 | 3 |
| r-headless | 1 | 0 |
| r-outlive (new) | 0 | 2 |
| r-offline (new) | 0 | 1 |
| f-engine | 2 | 0 |
| f-project | 1 | 2 |
| f-shell (new) | 0 | 5 |
| f-fixlib | 3 | 0 |
| f-patch | 2 | 0 |
| f-usbdmx | 6 | 0 |
| f-ddp | 2 | 1 |
| f-health (new) | 18 | 0 |
| f-reroute (new) | 16 | 0 |
| f-programmer | 1 | 0 |
| f-palettes | 1 | 0 |
| f-looks | 2 | 0 |
| f-fx | 4 | 0 |
| f-chaser | 1 | 0 |
| f-playbacks | 5 | 0 |
| f-panic | 2 | 5 |
| Total | 67 | 21 |

The other 65 rows have no test in these two groups.

## New rows

| Id | Line for `requirements.md` | Section | Tests that need it |
|---|---|---|---|
| r-outlive | `\| r-outlive \| The lights stay on when the window closes or the app is killed \| Close the window or kill the app: the output goes on and a new value still reaches the lights. The next start finds the same engine \|` | Product requirements | `shell.spec.ts`: kill the shell; close the window (2 calls, 3 runs) |
| r-offline | `\| r-offline \| The app works with no internet \| No request leaves the machine. The fonts come from the app's own files \|` | Product requirements | `status.spec.ts`: the app loads its fonts (1 call, 2 runs) |
| f-shell | `- **f-shell (N)** The app: one window and one engine. It starts its engine or finds the one that runs, and says which. A second start opens no second window.` | Foundation | `shell.spec.ts`: 5 calls (window shows the engine, second shell, port held, engine ends at start, window hidden or visible) |
| f-health | `- **f-health (N)** Output health: the desk says when an output is lost, late or back, with the numbers (lateness, press to light, drops).` | Outputs and inputs | `health_on_the_wire.rs` (13), 5 tests of `reroute/` |
| f-reroute | `- **f-reroute (N)** Change or remove an output while the show runs: no frame and no press is lost. A stop during the change is clean.` | Outputs and inputs | 16 tests of `reroute/` |

## The known candidates

| Candidate | Verdict | Reason |
|---|---|---|
| The lights stay on when the window closes or the app is killed | Confirm: r-outlive | r-rt names a frozen UI and frame timing. These tests measure no timing, so r-rt would look proven by them. r-headless is about the API |
| The app says when an output is lost or late | Confirm: f-health | r-visible lists LIVE, tempo, running items and Master. r-rt is the timing, not the report of it |
| Change an output while the show runs without a lost frame | Confirm: f-reroute | f-usbdmx and f-ddp are kinds of output. No row names a change of outputs in a show |
| Master | Reject | f-engine has "Grand master". The word in `GLOSSARY.md` is Master: the line of f-engine can say it |
| The app works with no internet: its own fonts | Confirm: r-offline | no row speaks of the network |
| f-shell (not in your list) | Add | without it 5 shell tests go to r-visible or r-headless with a weak fit, and the window test has no honest row |

## How to read the tables

| Column | Meaning |
|---|---|
| Bytes: yes | the test compares bytes that an adapter sent: a DDP socket or a fake serial port |
| Bytes: header | it reads the DDP header and length, not a level |
| Bytes: no | it reads only the API, a status, a file or the screen |
| Doubt | the row that competes, when the fit is weak |

The plant run (plan decision 6) gives the final answer for Bytes. This column is my reading of each body.

## Group 1: Playwright, the app (level app)

### `e2e/live-press.spec.ts`

Each test reads the DDP bytes of universe 2 after each step (`rig.frame`).

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| a tapped Blackout stays dark after the window closes... | f-panic | yes | |
| one Enter press or a held Enter toggles focused Blackout exactly once | f-panic | yes | f-hid (keyboard) |
| Blackout releases each held input once when the window reports blur, hidden | f-panic | yes | |
| Space, the pointer and another desk each keep Blackout dark... | f-panic | yes | |
| a saved pad follows the engine through held Enter, cancelled flashes and reconnect | r-first60 | yes | f-playbacks (flash) |
| a refused press is shown, and a health push cannot take the next flash's Started reply | r-first60 | yes | r-visible: the alert text is the first check |
| #432 an off Blackout and an off pad keep the focus, say why and send nothing | r-visible | yes | weak. No row says "an off control says why". f-hid (Tab) |

### `e2e/press.spec.ts`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| a cancelled touch on Blackout or a pad is no press: nothing latches | f-panic | no | r-first60 (the pad half). It opens the catalog page, with no engine |

### `e2e/status.spec.ts`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| channel 1, 2 set through the API goes out as DDP and the page says where the output sends | f-ddp | yes | r-headless (through the API) |
| shows connected, disconnected for the engine | r-visible | no | |
| shows other version for an engine that speaks another API version | r-visible | no | r-headless (one API) |
| the app loads Archivo, Big Shoulders Display from its own files, nothing from off the machine | r-offline | no | |

### `e2e/shell.spec.ts`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| save trouble and recovery follow the running show in both windows | f-project | yes | |
| kill the shell: the engine keeps sending, a new shell adopts it... | r-outlive | yes | r-headless |
| the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show | f-project | yes | f-fixlib: it also checks 1,782 fixtures read |
| close the window: the engine (started by the shell, adopted) keeps sending its DDP bytes | r-outlive | yes | r-rt |
| the window shows the engine on the test port | f-shell | no | r-visible |
| a second shell for the same engine opens no window and stops nothing | f-shell | no | r-outlive, r-headless |
| (another engine version, not Bossylights) on the port: the shell says so and starts its engine once the port is free | f-shell | yes | r-headless |
| an engine of its own that ends at start: the shell does not say the window talks to it | f-shell | no | r-visible. It reads the shell's text output only |
| a window (the tests start, a person starts): hidden or visible, focus | f-shell | no | weak. The hidden case is a crew rule (#316), not a thing that a user gets |

## Group 2: Rust scenarios (level engine)

### `wire/blackout_on_the_wire.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `blackout_moves_only_the_channels_its_rules_name` | f-panic | yes | f-engine also names blackout |
| `master_scales_only_what_follows_it` | f-engine | yes | |
| `two_hands_hold_blackout_until_both_let_go` | f-panic | yes | f-engine |

### `wire/channels_won_one_by_one.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_sixteen_bit_dimmer_is_won_as_one_word_in_both_orders` | f-engine | yes | f-playbacks |
| `a_sequence_item_that_leaves_a_light_out_reveals_the_autopilot_under_it` | f-playbacks | yes | f-chaser |
| `brightness_on_a_dimmerless_par_is_baked_into_its_colour` | f-playbacks | yes | f-engine, f-fixlib |
| `a_stopped_show_stays_or_reveals_per_channel_and_a_kept_play_is_released` | f-playbacks | yes | |

### `wire/dmx_usb_pro.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `unplugged_it_reconnects_and_runs_again_by_itself` | f-usbdmx | no | f-health. It reads status and counters |
| `an_adapter_plugged_in_after_its_output_was_set_is_not_found_then_runs` | f-usbdmx | no | |
| `a_dmx_usb_pro_output_is_set_again_replaced_and_moved_through_send` | f-usbdmx | yes | |
| `a_removed_dmx_usb_pro_output_frees_its_port_without_another_command` | f-usbdmx | no | |
| `usb_dmx_refuses_a_rate_above_44` | f-usbdmx | no | |
| `an_output_set_again_counts_what_its_new_widget_answered` | f-usbdmx | no | f-health (the health reading) |

### `wire/falling_dimmer_on_the_wire.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_falling_dimmer_is_0_at_full_and_255_at_none` | f-fixlib | yes | f-patch |

### `wire/fog_and_haze.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_brightness_never_moves_fog_or_haze` | f-fixlib | yes | f-programmer |

### `wire/health_on_the_wire.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `frames_2_ms_late_warn_once_at_the_second_bad_window_then_recover_once_on_time` | f-health | yes | |
| `a_row_names_what_follows_its_handoff_for_its_kind_and_patched_slots` | f-health | yes | f-usbdmx |
| `a_widget_that_answers_has_its_own_break_mark_and_rate_in_its_row` | f-health | yes | f-usbdmx |
| `a_row_of_a_device_brought_by_a_test_names_its_one_part_not_known` | f-health | no | weak. A test device: no user has one |
| `a_press_1_ms_before_a_deadline_served_2_ms_after_is_in_the_first_eligible_frame_and_its_window` | f-health | yes | r-first60 (the press is in the next frame) |
| `a_device_that_fails_then_takes_frames_is_lost_once_then_back_once` | f-health | yes | |
| `a_query_keeps_pending_events_and_health_waits_500_ms_of_engine_time` | f-health | yes | |
| `first_health_waits_after_a_subscribe_picture_with_an_old_snapshot` | f-health | yes | |
| `an_unchanged_health_revision_is_not_resent_while_frames_keep_arriving` | f-health | yes | |
| `a_loss_at_the_last_grid_time_resets_the_timing_state` | f-health | yes | |
| `an_unavailable_repeat_cannot_confirm_lateness_on_the_wire` | f-health | yes | |
| `a_return_after_the_grid_does_not_warn_at_the_unavailable_endpoint` | f-health | yes | |
| `a_fresh_engine_has_no_health_and_a_slow_socket_counts_what_it_missed_and_stays_open` | f-health | yes | r-headless |

### `wire/held_lights.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_client_reads_back_what_a_light_holds_after_each_set_and_release` | r-headless | no | weak. f-programmer ("see it at once") |

### `wire/last_pixel.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `the_last_pixel_an_rgb_output_sends_is_patched_and_lit_one_channel_over_is_refused` | f-ddp | yes | f-patch |

### `wire/mover_step_on_the_wire.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `mover_properties_reach_their_channels_at_address_1` | f-looks | yes | f-programmer |
| `a_gobo_cuts_to_its_slot_and_a_colour_not_on_the_wheel_is_refused` | f-looks | yes | f-fixlib (named ranges) |
| `each_gobo_wheel_wins_on_its_own` | f-engine | yes | f-playbacks, f-looks. Changed after the plan check: it shows no layers |

### `wire/pixels.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_strip_of_300_rgbw_pixels_on_universes_1_to_3_pixel_171_green_sends_0_255_0_0` | f-ddp | yes | f-patch |

### `wire/shared_channel.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_dimmer_two_heads_name_is_the_fixtures_own_light_and_nothing_overlaps_it` | f-patch | yes | f-fixlib |
| `a_master_dimmer_is_the_only_dimming_of_cells_without_one` | f-fixlib | yes | f-patch |
| `a_master_dimmer_beside_head_dimmers_rests_open` | f-fixlib | yes | f-patch. New with #395 part 3, named in the eleventh session |

### `wire/streams.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_patch_and_the_outputs_never_leave_a_fixture_over_universes_no_output_streams` | f-patch | no | f-ddp. It reads refusals and that nothing changed |

### `wire/waves_on_the_wire.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_grid_with_a_spare_place_takes_its_heads_row_by_row` | f-fx | yes | f-groups, f-matrix |
| `matrix_columns_follow_head_order_at_beat_tempo_and_wrap_boundaries` | f-fx | yes | f-matrix |
| `one_beat_wave_rounds_exact_swatch_midpoints_on_dmx` | f-fx | yes | |
| `a_once_sequence_keeps_the_left_limit_of_its_fade_into_a_wave` | f-chaser | yes | f-fx |
| `group_reorder_and_palette_edits_reach_a_wave_and_a_playing_sequence` | f-palettes | yes | f-fx, f-groups. "Linked, not copied" is what it shows |
| `one_beat_wave_rounds_both_channels_up_at_an_exact_midpoint` | f-fx | yes | |

### `wire/who_wins_on_the_wire.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `rank_stop_and_release_decide_each_light_on_dmx` | f-playbacks | yes | f-engine (Highest, Latest) |
| `a_grab_holds_until_its_end_or_release_on_dmx` | f-programmer | yes | f-playbacks. Not f-autopilot: no autopilot exists yet |

### `reroute/cutover.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `the_next_open_waits_for_the_previous_cutover_to_be_visible` | f-reroute | yes | |
| `stop_discards_the_held_frame_and_answers_the_waiting_writer` | f-reroute | yes | |
| `an_old_retry_in_flight_at_cutover_recovers_the_reused_adapter` | f-reroute | yes | |
| `a_removal_after_acceptance_cannot_bring_back_the_accepted_lane` | f-reroute | yes | |
| `a_fresh_adapter_on_the_same_route_waits_for_the_old_frames_and_drain` | f-reroute | yes | |
| `the_new_run_shows_how_late_its_held_frames_were` | f-health | header | f-reroute |
| `t9_counts_its_own_outputs_old_frames_before_any_other` | f-health | header | weak. f-reroute. It reads only the order of two counts |
| `an_open_begun_before_t9_waits_for_it_or_is_refused` | f-reroute | header | |
| `a_pending_explicit_route_streams_no_patched_fixture_until_t9` | f-reroute | no | f-patch (a refused patch) |
| `the_old_runs_counters_end_at_the_last_snapshot_before_t9` | f-health | yes | f-reroute |

### `reroute/reroute_drain_seen_by_a_second_client.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_second_clients_picture_keeps_the_old_run_until_the_reroute_is_accepted` | f-reroute | yes | |

### `reroute/reroute_keeps_a_due_press.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_single_due_press_queued_before_reroute_reaches_the_old_run` | f-reroute | yes | |

### `reroute/reroute_keeps_reported_failures.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `a_failure_returned_before_reroute_is_kept_on_the_same_adapter` | f-health | yes | f-reroute |

### `reroute/reroute_usb_health.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `health_reports_a_usb_return_even_if_the_reader_missed_the_rerouted_outage` | f-health | yes | f-reroute, f-usbdmx |

### `reroute/stop_during_switches.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `stopping_cancels_a_queued_frame_even_with_a_remove_at_the_next_cutoff` | f-reroute | no | a test device hears the frame, no adapter sends it |
| `a_stopped_engine_begins_no_switch` | f-reroute | no | |
| `finishing_an_open_after_stop_does_not_accept_or_queue_the_route` | f-reroute | no | |
| `a_stop_after_the_switch_is_queued_still_answers_stopping` | f-reroute | no | |
| `abandoning_an_opening_does_not_hold_the_only_opener_forever` | f-reroute | no | |
| `abandoning_an_opened_restart_puts_the_output_back` | f-reroute | no | |
| `a_stop_before_open_opens_no_device` | f-reroute | no | |

### `performance/whole_performance.rs`

| Test | Row | Bytes | Doubt |
|---|---|---|---|
| `the_night_and_its_replay_reach_each_outputs_first_due_frame` | f-project | yes | r-first60 (the first due frame), f-playbacks. It reads DMX and DDP |

## Group 3: Playwright, the catalog

`npm run test:catalog` runs `playwright test -c ui/src/catalog`. The config is `ui/src/catalog/playwright.config.ts` (`testMatch: "catalog.spec.ts"`, no engine).

| File | `test(` calls | What it tests |
|---|---|---|
| `ui/src/catalog/catalog.spec.ts` | 119 (69 at the top level, 49 in a `for` loop, 1 in `test.describe`) | each control of the catalog alone, with no engine: what a press sends (shown as text), the keyboard, an off control and its reason, widths at each window size, lamps, the review tool |

No test of this file sends DMX. 119 is more than 40, so no map. The choices:

| Choice | Rule | New rows | |
|---|---|---|---|
| A | The catalog stays out of the proof table (plan decision 2) | 0 | recommended |
| B | One row for the file: `r-catalog`, "You see and rate each control in the catalog before a screen uses it" | 1 | the rule, if the owner wants the catalog in |
| C | The row comes from the tag at the start of the title (`UX-nn`, `#issue`) | a table of 37 tags | 17 titles have no tag |

- Why A: the cell of a catalog row can never go green. A byte plant turns none of its tests red.
- With B or C, the test `#377 ... is loaded from the catalog's own files` goes to r-offline.
- `e2e/press.spec.ts` is a catalog test that lives in `e2e/`: it stays "half" for the same reason.

## Not sure

A second reader should judge these.

1. `shell.spec.ts`, a window the tests start or a person starts: f-shell, or a crew rule with no row.
2. `shell.spec.ts`, an engine of its own that ends at start: f-shell or r-visible.
3. `shell.spec.ts`, the engine the shell starts reads the fixtures, has universe 5, keeps the show: f-project or f-fixlib. One test, three claims.
4. `live-press.spec.ts`, #432 an off Blackout and an off pad: r-visible, or a new row "an off control says why".
5. `live-press.spec.ts`, a refused press is shown: r-first60 or r-visible.
6. `press.spec.ts`, a cancelled touch: f-panic or r-first60.
7. `held_lights.rs`, `a_client_reads_back_what_a_light_holds...`: r-headless or f-programmer.
8. `whole_performance.rs`: f-project, r-first60 or f-playbacks.
9. `waves_on_the_wire.rs`, `group_reorder_and_palette_edits...`: f-palettes or f-fx.
10. `blackout_on_the_wire.rs`, the two Blackout tests: f-panic or f-engine.
11. `health_on_the_wire.rs`, `a_row_of_a_device_brought_by_a_test...`: f-health, but only a test has such a device.
12. `health_on_the_wire.rs`, `a_press_1_ms_before_a_deadline...`: f-health or r-first60.
13. `cutover.rs`, `t9_counts_its_own_outputs_old_frames_before_any_other`: f-health or f-reroute.
14. `channels_won_one_by_one.rs`, `brightness_on_a_dimmerless_par...`: f-playbacks, f-engine or f-fixlib.
15. `who_wins_on_the_wire.rs`, `a_grab_holds_until_its_end_or_release_on_dmx`: f-programmer or f-playbacks.
