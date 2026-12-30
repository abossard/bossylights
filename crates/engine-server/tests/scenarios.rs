// Each child remains a separately named scenario in one integration test target.
#[path = "../../outputs/tests/common/mod.rs"]
mod output_common;
#[path = "../../outputs/tests/common/stream.rs"]
mod output_stream;
#[path = "common/mod.rs"]
mod wire_common;

#[path = "scenarios/wire/blackout_on_the_wire.rs"]
mod blackout_on_the_wire;
#[path = "scenarios/wire/channels_won_one_by_one.rs"]
mod channels_won_one_by_one;
#[path = "scenarios/wire/connection_limit.rs"]
mod connection_limit;
#[path = "scenarios/reroute/cutover.rs"]
mod cutover;
#[path = "scenarios/wire/dmx_usb_pro.rs"]
mod dmx_usb_pro;
#[path = "scenarios/wire/falling_dimmer_on_the_wire.rs"]
mod falling_dimmer_on_the_wire;
#[path = "scenarios/wire/fog_and_haze.rs"]
mod fog_and_haze;
#[path = "scenarios/wire/front_on_the_wire.rs"]
mod front_on_the_wire;
#[path = "scenarios/wire/fx_on_the_wire.rs"]
mod fx_on_the_wire;
#[path = "scenarios/wire/hardware_checks.rs"]
mod hardware_checks;
#[path = "scenarios/wire/message_size.rs"]
mod message_size;
#[path = "scenarios/wire/mover_cue_on_the_wire.rs"]
mod mover_cue_on_the_wire;
#[path = "scenarios/wire/outputs_on_the_wire.rs"]
mod outputs_on_the_wire;
#[path = "scenarios/wire/pixels.rs"]
mod pixels;
#[path = "scenarios/wire/press_behind_an_edit.rs"]
mod press_behind_an_edit;
#[path = "scenarios/reroute/reroute_drain_seen_by_a_second_client.rs"]
mod reroute_drain_seen_by_a_second_client;
#[path = "scenarios/reroute/reroute_keeps_a_due_press.rs"]
mod reroute_keeps_a_due_press;
#[path = "scenarios/reroute/reroute_keeps_reported_failures.rs"]
mod reroute_keeps_reported_failures;
#[path = "scenarios/reroute/reroute_usb_records.rs"]
mod reroute_usb_records;
#[path = "scenarios/wire/shared_channel.rs"]
mod shared_channel;
#[path = "scenarios/wire/show_outputs.rs"]
mod show_outputs;
#[path = "scenarios/reroute/stop_during_switches.rs"]
mod stop_during_switches;
mod test_text;
mod test_waits;
#[path = "scenarios/reroute/two_outputs_open_side_by_side.rs"]
mod two_outputs_open_side_by_side;
#[path = "scenarios/wire/values_on_the_wire.rs"]
mod values_on_the_wire;
#[path = "scenarios/wire/who_wins_on_the_wire.rs"]
mod who_wins_on_the_wire;
#[path = "scenarios/performance/whole_performance.rs"]
mod whole_performance;
