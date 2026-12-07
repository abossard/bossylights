# #499 part 3: the hand table of the plant run

Made by reading the tests at commit c1543931 (the tree of `wip/499` at 9c9d94fa is the same). No test ran.

| Set | Found | Reads DDP | Reads USB | Reads both | Reads none | `ddp` red | `ddp` green | `ddp` unsure | `dmx-usb-pro` red | `dmx-usb-pro` green | `dmx-usb-pro` unsure |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Scenario tests | 83 | 16 | 45 | 1 | 21 | 17 | 66 | 0 | 46 | 37 | 0 |
| App runs | 29 | 18 | 0 | 0 | 11 | 18 | 11 | 0 | 0 | 29 | 0 |

- Scenario tests: grep finds 83 `#[test]` and `#[tokio::test]` attributes in the 22 files. The table has 83 lines.
- App runs: grep finds 22 `test(` calls in 5 spec files. 7 calls are in loops of 2, so 29 runs. No app test reads USB.
- Wait times: "60 s hang guard" is `HANG_GUARD`. "5 s poll" is the default timeout of `expect.poll`. "Shell deadline" is 600 s from the start of the test (`HANG_MS` in `e2e/shell.spec.ts`).

## Scenario tests

The files are in `crates/engine-server/tests/scenarios/`. A file:line in "Why" is in the file of its row, unless the line names a different file.

| File | Test | Line | Reads wire bytes of | Under plant `ddp` | Under plant `dmx-usb-pro` | Why (file:line of the first check that decides) |
|---|---|---|---|---|---|---|
| performance/whole_performance.rs | the_night_and_its_replay_reach_each_outputs_first_due_frame | 342 | both | red (at once) | red (at once) | `dmx-usb-pro`: the first attach compares DMX slots 1 to 6 with 0 at whole_performance.rs:220 (from :182). `ddp`: the DMX attach passes, then the DDP attach compares packet bytes 10 to 15 with 0 at :241 (from :182). |
| reroute/cutover.rs | the_next_open_waits_for_the_previous_cutover_to_be_visible | 78 | DDP | red (at once) | green | `walk`: cutover.rs:133 wants 11 in DDP byte 1. |
| reroute/cutover.rs | stop_discards_the_held_frame_and_answers_the_waiting_writer | 84 | DDP | red (at once) | green | `walk`: cutover.rs:133 wants 11, before the Stop branch. |
| reroute/cutover.rs | an_old_retry_in_flight_at_cutover_recovers_the_reused_adapter | 239 | DDP | red (at once) | green | cutover.rs:295 wants 11. |
| reroute/cutover.rs | a_removal_after_acceptance_cannot_bring_back_the_accepted_lane | 351 | DDP | red (at once) | green | cutover.rs:378 wants 11. |
| reroute/cutover.rs | a_fresh_adapter_on_the_same_route_waits_for_the_old_frames_and_drain | 411 | DDP | red (at once) | green | cutover.rs:503 wants [11, 73] on the old wire. |
| reroute/cutover.rs | the_new_run_shows_how_late_its_held_frames_were | 530 | none | green | green | `read` at :547 and :576 checks only the head (size, bytes 2 to 9) and the test drops the value. The verdict comes from health samples. |
| reroute/cutover.rs | t9_counts_its_own_outputs_old_frames_before_any_other | 603 | none | green | green | `both` at :617 drops the value. The verdict comes from `Counted` events (:645). |
| reroute/cutover.rs | an_open_begun_before_t9_waits_for_it_or_is_refused | 652 | none | green | green | `read` at :684 drops the value. The verdict comes from opens and answers. |
| reroute/cutover.rs | a_pending_explicit_route_streams_no_patched_fixture_until_t9 | 716 | none | green | green | No wire read. Patch answers only. |
| reroute/cutover.rs | the_old_runs_counters_end_at_the_last_snapshot_before_t9 | 773 | DDP | red (at once) | green | :790 drops the value, then cutover.rs:807 wants 77. |
| reroute/reroute_drain_seen_by_a_second_client.rs | a_second_clients_picture_keeps_the_old_run_until_the_reroute_is_accepted | 53 | DDP | red (at once) | green | :97 wants 11 in DDP byte 1. |
| reroute/reroute_keeps_a_due_press.rs | a_single_due_press_queued_before_reroute_reaches_the_old_run | 37 | DDP | red (at once) | green | :95 wants 11. |
| reroute/reroute_keeps_reported_failures.rs | a_failure_returned_before_reroute_is_kept_on_the_same_adapter | 50 | DDP | red (at once) | green | :90 wants 11. `LosingAdapter` reads the engine frame, not the wire. |
| reroute/reroute_usb_health.rs | health_reports_a_usb_return_even_if_the_reader_missed_the_rerouted_outage | 67 | USB | green | red (at once) | :102 wants 11 in message byte 5 (slot 1). |
| reroute/stop_during_switches.rs | stopping_cancels_a_queued_frame_even_with_a_remove_at_the_next_cutoff | 32 | none | green | green | Test device `HeldOutput`: it reads the engine frame (:22, :60), not a wire. |
| reroute/stop_during_switches.rs | a_stopped_engine_begins_no_switch | 86 | none | green | green | Test device `Output` from the opener. No wire. |
| reroute/stop_during_switches.rs | finishing_an_open_after_stop_does_not_accept_or_queue_the_route | 117 | none | green | green | Test device `Output`. No wire. |
| reroute/stop_during_switches.rs | a_stop_after_the_switch_is_queued_still_answers_stopping | 158 | none | green | green | Test device `Output`. No wire. |
| reroute/stop_during_switches.rs | abandoning_an_opening_does_not_hold_the_only_opener_forever | 194 | none | green | green | Test device `Output`. No wire. |
| reroute/stop_during_switches.rs | abandoning_an_opened_restart_puts_the_output_back | 222 | none | green | green | Test device `Output`. No wire. |
| reroute/stop_during_switches.rs | a_stop_before_open_opens_no_device | 272 | none | green | green | Test device `Output`. No wire. |
| wire/blackout_on_the_wire.rs | blackout_moves_only_the_channels_its_rules_name | 266 | USB | green | red (after a wait: 60 s hang guard) | :290 waits for 200 (`until_heard` :253, guard :256). |
| wire/blackout_on_the_wire.rs | master_scales_only_what_follows_it | 299 | USB | green | red (after a wait: 60 s hang guard) | :339 waits for the held bytes. |
| wire/blackout_on_the_wire.rs | two_hands_hold_blackout_until_both_let_go | 368 | USB | green | red (after a wait: 60 s hang guard) | :377 waits for 200. |
| wire/channels_won_one_by_one.rs | a_sixteen_bit_dimmer_is_won_as_one_word_in_both_orders | 107 | USB | green | red (after a wait: 60 s hang guard) | :142 (`until_dmx` :24, guard :27). |
| wire/channels_won_one_by_one.rs | a_sequence_item_that_leaves_a_light_out_reveals_the_autopilot_under_it | 155 | USB | green | red (after a wait: 60 s hang guard) | :175 waits for 17 and 0. |
| wire/channels_won_one_by_one.rs | brightness_on_a_dimmerless_par_is_baked_into_its_colour | 189 | USB | green | red (after a wait: 60 s hang guard) | :219 waits for blue. |
| wire/channels_won_one_by_one.rs | a_stopped_show_stays_or_reveals_per_channel_and_a_kept_play_is_released | 272 | USB | green | red (after a wait: 60 s hang guard) | :294 waits for 17 and 33. |
| wire/dmx_usb_pro.rs | unplugged_it_reconnects_and_runs_again_by_itself | 70 | none | green | green | `reader` reads each message and drops it (:44). Status and counters only. |
| wire/dmx_usb_pro.rs | an_adapter_plugged_in_after_its_output_was_set_is_not_found_then_runs | 134 | none | green | green | `reader` drops the bytes. Statuses only. |
| wire/dmx_usb_pro.rs | a_dmx_usb_pro_output_is_set_again_replaced_and_moved_through_send | 275 | USB | green | red (after a wait: 60 s hang guard) | `take_all` looks for `7E 06 01 02 00 level` (:216, :237). Slot 1 is level ^ 0x5A, so :316 times out. |
| wire/dmx_usb_pro.rs | a_removed_dmx_usb_pro_output_frees_its_port_without_another_command | 345 | none | green | green | Opens the port only (:352). |
| wire/dmx_usb_pro.rs | usb_dmx_refuses_a_rate_above_44 | 364 | none | green | green | Opens no device. Answers only. |
| wire/dmx_usb_pro.rs | an_output_set_again_counts_what_its_new_widget_answered | 405 | none | green | green | Its `Heard` is filled and never read. Handoff readings only (:446). |
| wire/falling_dimmer_on_the_wire.rs | a_falling_dimmer_is_0_at_full_and_255_at_none | 66 | DDP | red (after a wait: 60 s hang guard) | green | :96 waits for 0 at channel 37 (`when_37_shows` :54, guard :57). The wire shows 0x5A. |
| wire/fog_and_haze.rs | a_brightness_never_moves_fog_or_haze | 59 | DDP | red (after a wait: 60 s hang guard) | green | :106 waits for the PAR at 255 0 0 128 (`when_the_par_shows` :46, guard :50). |
| wire/hardware_checks.rs | adapter_found_names_the_usb_id_and_the_answer_of_the_widget | 138 | none | green | green | The script prints engine status and the widget answer. No slot read. |
| wire/hardware_checks.rs | dmx_out_sends_each_channel_at_0_and_counts_the_frames | 156 | USB | green | red (at once, after the 1 s check) | :164 wants every slot at 0. |
| wire/hardware_checks.rs | a_light_with_a_dimmer_only_answers | 287 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281 `until_lit` (:235, guard :239). |
| wire/hardware_checks.rs | a_light_whose_shutter_is_closed_at_0_answers_with_its_shutter_at_rest | 298 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281. |
| wire/hardware_checks.rs | a_light_with_a_16_bit_dimmer_answers_with_both_bytes | 309 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281. |
| wire/hardware_checks.rs | a_light_with_rgb_only_answers_white | 320 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281. |
| wire/hardware_checks.rs | a_light_with_a_dimmer_and_rgb_answers_white | 326 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281. |
| wire/hardware_checks.rs | a_light_with_four_cells_answers_with_each_cell | 337 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281. |
| wire/hardware_checks.rs | a_light_answers_in_the_universe_of_output_1 | 349 | USB | green | red (after a wait: 60 s hang guard) | `answers`: :281. |
| wire/hardware_checks.rs | a_fog_machine_with_fog_in_the_intensity_group_is_refused | 382 | USB | green | red (at once) | `refused`: :375 wants every slot at 0, after `until_more` (:372). |
| wire/hardware_checks.rs | a_fog_machine_with_a_fog_dimmer_preset_is_refused | 394 | USB | green | red (at once) | `refused`: :375. |
| wire/hardware_checks.rs | a_light_is_not_patched_while_blackout_is_on | 408 | none | green | green | Script output and patch only. |
| wire/hardware_checks.rs | a_fixture_an_earlier_check_left_is_removed_first | 421 | USB | green | red (after a wait: 60 s hang guard) | :444 `until_lit`. |
| wire/hardware_checks.rs | blackout_while_the_light_is_on_ends_the_check | 451 | USB | green | red (after a wait: 60 s hang guard) | :454 `until_lit`. The 600 s check process runs on until the test ends. |
| wire/hardware_checks.rs | ctrl_c_while_the_light_is_on_makes_it_dark | 469 | USB | green | red (after a wait: 60 s hang guard) | :489 `until_lit`, after the script says "The light is on." |
| wire/health_on_the_wire.rs | frames_2_ms_late_warn_once_at_the_second_bad_window_then_recover_once_on_time | 460 | USB | green | red (at once, at the end) | The health checks pass. :554 wants slot 1 at 91 in every frame. |
| wire/health_on_the_wire.rs | a_row_names_what_follows_its_handoff_for_its_kind_and_patched_slots | 562 | USB | green | red (at once) | :576 wants 255. Its DDP output 2 is never read. |
| wire/health_on_the_wire.rs | a_widget_that_answers_has_its_own_break_mark_and_rate_in_its_row | 628 | USB | green | red (at once) | :642 wants 255. Its DDP output 2 is never read. |
| wire/health_on_the_wire.rs | a_row_of_a_device_brought_by_a_test_names_its_one_part_not_known | 686 | none | green | green | Test device `Taker`. No wire. |
| wire/health_on_the_wire.rs | a_press_1_ms_before_a_deadline_served_2_ms_after_is_in_the_first_eligible_frame_and_its_window | 725 | USB | green | red (at once, at the end) | :770 wants 0 before the press and 91 after it. |
| wire/health_on_the_wire.rs | a_device_that_fails_then_takes_frames_is_lost_once_then_back_once | 776 | USB | green | red (at once, at the end) | :819 wants 91 in every frame. |
| wire/health_on_the_wire.rs | a_query_keeps_pending_events_and_health_waits_500_ms_of_engine_time | 825 | USB | green | red (at once, at the end) | :885 wants 91. |
| wire/health_on_the_wire.rs | first_health_waits_after_a_subscribe_picture_with_an_old_snapshot | 891 | USB | green | red (at once) | :910 wants 91. |
| wire/health_on_the_wire.rs | an_unchanged_health_revision_is_not_resent_while_frames_keep_arriving | 935 | USB | green | red (at once) | :957 wants 91 in every frame. |
| wire/health_on_the_wire.rs | a_loss_at_the_last_grid_time_resets_the_timing_state | 968 | USB | green | red (at once) | :982 wants 91. |
| wire/health_on_the_wire.rs | an_unavailable_repeat_cannot_confirm_lateness_on_the_wire | 1012 | USB | green | red (at once) | :1047 wants 91 in every frame. |
| wire/health_on_the_wire.rs | a_return_after_the_grid_does_not_warn_at_the_unavailable_endpoint | 1064 | USB | green | red (at once) | :1082 wants 91. |
| wire/health_on_the_wire.rs | a_fresh_engine_has_no_health_and_a_slow_socket_counts_what_it_missed_and_stays_open | 1106 | USB | green | red (at once, at the end) | :1183 wants 91 in every frame. |
| wire/held_lights.rs | a_client_reads_back_what_a_light_holds_after_each_set_and_release | 101 | none | green | green | No output. Picture and `Changed` only. |
| wire/last_pixel.rs | the_last_pixel_an_rgb_output_sends_is_patched_and_lit_one_channel_over_is_refused | 110 | DDP | red (after a wait: 60 s hang guard) | green | :159 (`until_frame` :92, guard :101). |
| wire/mover_step_on_the_wire.rs | mover_properties_reach_their_channels_at_address_1 | 201 | USB | green | red (after a wait: 60 s hang guard) | :228 (`until_dmx` :185, guard :189), first case. |
| wire/mover_step_on_the_wire.rs | a_gobo_cuts_to_its_slot_and_a_colour_not_on_the_wheel_is_refused | 238 | USB | green | red (after a wait: 60 s hang guard) | :319 waits for 24 at channel 7. |
| wire/mover_step_on_the_wire.rs | each_gobo_wheel_wins_on_its_own | 346 | USB | green | red (after a wait: 60 s hang guard) | :356 waits for the first wheel byte. |
| wire/pixels.rs | a_strip_of_300_rgbw_pixels_on_universes_1_to_3_pixel_171_green_sends_0_255_0_0 | 124 | DDP | red (after a wait: 60 s hang guard) | green | :175 (`until_frame` :90, guard :99). |
| wire/shared_channel.rs | a_dimmer_two_heads_name_is_the_fixtures_own_light_and_nothing_overlaps_it | 147 | DDP | red (after a wait: 60 s hang guard) | green | :179 (`until` :134, guard :138). |
| wire/shared_channel.rs | a_master_dimmer_is_the_only_dimming_of_cells_without_one | 184 | DDP | red (after a wait: 60 s hang guard) | green | :210. |
| wire/shared_channel.rs | a_master_dimmer_beside_head_dimmers_rests_open | 215 | DDP | red (after a wait: 60 s hang guard) | green | :244. |
| wire/streams.rs | a_patch_and_the_outputs_never_leave_a_fixture_over_universes_no_output_streams | 44 | none | green | green | DDP outputs are set, but nobody reads the socket. Refusals only. |
| wire/waves_on_the_wire.rs | a_grid_with_a_spare_place_takes_its_heads_row_by_row | 191 | USB | green | red (at once) | :242. `Desk::frame` takes the next message (:108). |
| wire/waves_on_the_wire.rs | matrix_columns_follow_head_order_at_beat_tempo_and_wrap_boundaries | 253 | USB | green | red (at once) | :292 wants 173. |
| wire/waves_on_the_wire.rs | one_beat_wave_rounds_exact_swatch_midpoints_on_dmx | 349 | USB | green | red (at once, at the end) | :389. |
| wire/waves_on_the_wire.rs | a_once_sequence_keeps_the_left_limit_of_its_fade_into_a_wave | 394 | USB | green | red (at once, at the end) | :433. |
| wire/waves_on_the_wire.rs | group_reorder_and_palette_edits_reach_a_wave_and_a_playing_sequence | 446 | USB | green | red (at once) | :489. |
| wire/waves_on_the_wire.rs | one_beat_wave_rounds_both_channels_up_at_an_exact_midpoint | 595 | USB | green | red (at once, at the end) | :635. |
| wire/who_wins_on_the_wire.rs | rank_stop_and_release_decide_each_light_on_dmx | 218 | USB | green | red (after a wait: 60 s hang guard) | :224 (`until_dmx` :34, guard :37). |
| wire/who_wins_on_the_wire.rs | a_grab_holds_until_its_end_or_release_on_dmx | 378 | USB | green | red (after a wait: 60 s hang guard) | :385. |

## App runs

The files are in `e2e/`. The page tests use the engine of `playwright.config.ts`. The shell tests use `playwright.shell.config.ts`.

| File | Test | Line | Reads wire bytes of | Under plant `ddp` | Under plant `dmx-usb-pro` | Why (file:line of the first check that decides) |
|---|---|---|---|---|---|---|
| live-press.spec.ts | a tapped Blackout stays dark after the window closes until a long release, including after a cancelled press | 153 | DDP | red (after a wait: 5 s poll) | green | The `rig` setup fails before the body: live-press.spec.ts:54 (from :56) wants [200, 0, 0, 91, 0, 0]. |
| live-press.spec.ts | one Enter press or a held Enter toggles focused Blackout exactly once | 202 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| live-press.spec.ts | Blackout releases each held input once when the window reports blur | 232 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| live-press.spec.ts | Blackout releases each held input once when the window reports hidden | 232 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| live-press.spec.ts | Space, the pointer and another desk each keep Blackout dark until their own release | 254 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| live-press.spec.ts | a saved pad follows the engine through held Enter, cancelled flashes and reconnect | 298 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| live-press.spec.ts | a refused press is shown, and a health push cannot take the next flash's Started reply | 384 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| live-press.spec.ts | #432 an off Blackout and an off pad keep the focus, say why and send nothing | 437 | DDP | red (after a wait: 5 s poll) | green | `rig` setup, :54. |
| press.spec.ts | a cancelled touch on Blackout or a pad is no press: nothing latches | 7 | none | green | green | Catalog page only. No engine output. |
| shell.spec.ts | save trouble and recovery follow the running show in both windows | 201 | DDP | red (after a wait: shell deadline) | green | :236 waits for 39 in byte 1 (`drive` at :247). |
| shell.spec.ts | kill the shell: the engine keeps sending, a new shell adopts it and the frame count goes on | 299 | DDP | red (after a wait: shell deadline) | green | :317 waits for 88. |
| shell.spec.ts | the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show | 330 | DDP | red (after a wait: shell deadline) | green | :344 waits for 200 (`lightUp` at :357). |
| shell.spec.ts | close the window: the engine started by the shell keeps sending its DDP bytes | 417 | DDP | red (at once) | green | :442 takes any packet, then :443 wants 77. The wire shows 23. |
| shell.spec.ts | close the window: the engine adopted keeps sending its DDP bytes | 417 | DDP | red (at once) | green | :443 wants 77. The wire shows 23. |
| shell.spec.ts | the window shows the engine on the test port | 509 | none | green | green | Window text only. |
| shell.spec.ts | a second shell for the same engine opens no window and stops nothing | 527 | none | green | green | Shell text and health only. |
| shell.spec.ts | another engine version on the port: the shell says so and starts its engine once the port is free | 545 | DDP | red (after a wait: shell deadline) | green | :568 waits for 77. |
| shell.spec.ts | something that is not Bossylights on the port: the shell says so and starts its engine once the port is free | 545 | DDP | red (after a wait: shell deadline) | green | :568 waits for 77. |
| shell.spec.ts | an engine of its own that ends at start: the shell does not say the window talks to it | 578 | none | green | green | Shell text only. |
| shell.spec.ts | a window the tests start: hidden, focus false | 614 | none | green | green | Window visibility and focus only. |
| shell.spec.ts | a window a person starts: visible, focus true | 614 | none | green | green | Window visibility and focus only. It is skipped when `CI` is not set (:616). |
| status.spec.ts | channel 1 set through the API goes out as DDP and the page says where the output sends | 17 | DDP | red (after a wait: 5 s poll) | green | :34 waits for 0 in byte 10. The wire shows 90. |
| status.spec.ts | channel 2 set through the API goes out as DDP and the page says where the output sends | 17 | DDP | red (after a wait: 5 s poll) | green | :34 waits for 0 in byte 11. |
| status.spec.ts | shows connected for the test engine | 52 | none | green | green | Page status only. |
| status.spec.ts | shows disconnected for an address with no engine | 52 | none | green | green | Page status only. |
| status.spec.ts | shows other version for an engine that speaks another API version | 58 | none | green | green | A fake HTTP server. No engine output. |
| status.spec.ts | the app loads Archivo from its own files, nothing from off the machine | 81 | none | green | green | Fonts and requests only. |
| status.spec.ts | the app loads Big Shoulders Display from its own files, nothing from off the machine | 81 | none | green | green | Fonts and requests only. |
| trace.spec.ts | the trace writes a pad press, Blackout and an output that goes away, in this order | 57 | DDP | red (after a wait: 5 s poll) | green | :100 wants [0, 0, 0]. |
