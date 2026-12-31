//! Real fixture controls on loopback DDP. Each assertion observes a complete universe
//! written after the command, identified by a changing marker in an unpatched channel.

use super::ddp::{Desk, raw};
use rig::channels::{Shape, Width, lower, to_native};
use serde_json::json;

#[tokio::test]
async fn an_ordinary_dimmer_follows_master_and_blackout_on_the_wire() {
    let mut desk = Desk::patch(
        "../rig/tests/definitions",
        "PAR",
        "Chauvet",
        "SlimPAR 38",
        "7 channel",
    )
    .await;
    let fixture = json!({"Fixture":{"fixture":1}});
    desk.send(raw(6, 17)).await; // RGB operating mode, 0..31
    desk.send(json!({"SetColour":{"target": fixture, "red":0xeeee,"green":0x1111,"blue":0x3333}}))
        .await;
    desk.send(json!({"SetIntensity":{"target": fixture, "intensity":200 * 257}}))
        .await;
    desk.expect(&[238, 17, 51, 0, 0, 17, 200]).await;
    for (request, dimmer) in [
        (json!({"SetMaster":{"level":128}}), 100), // round(200 x 128 / 255)
        (json!({"Blackout":{"on":true}}), 0),
        (json!({"Blackout":{"on":false}}), 100),
        (json!({"SetMaster":{"level":255}}), 200),
    ] {
        desk.send(request).await;
        desk.expect(&[238, 17, 51, 0, 0, 17, dimmer]).await;
    }
}

#[tokio::test]
async fn master_and_blackout_change_leds_but_hold_haze_fan_and_fog_on_the_wire() {
    let mut desk = Desk::patch(
        "../rig/tests/definitions",
        "Hazer",
        "Stairville",
        "Hz-200 DMX",
        "Default",
    )
    .await;
    for (id, address, maker, model, mode) in [
        (2, 3, "American DJ", "Fog Fury Jett", "5 Channel"),
        (3, 8, "Test", "Group-only smoke pump", "Default"),
    ] {
        let patch = json!({"Patch": {
            "name": model, "maker": maker, "model": model, "mode": mode,
            "at": {"universe": 1, "address": address}
        }});
        assert_eq!(
            super::patch_once_read(&mut desk.socket, &patch).await,
            json!({"Patched": {"fixture": id}})
        );
    }

    // Hz-200: Haze, Fan Speed. Jett 5 Channel: Fog (32..255 = Max Fog), R, G, B, Amber.
    // Address 8 is a handwritten Smoke definition that labels its only channel "Intensity".
    let fixture = json!({"Fixture": {"fixture": 2}});
    desk.send(json!({"SetIntensity": {"target": fixture, "intensity": 65535}}))
        .await;
    desk.send(json!({"SetColour": {"target": fixture,
        "red": 240 * 257, "green": 160 * 257, "blue": 64 * 257}}))
        .await;
    for (address, value) in [(1, 173), (2, 91), (3, 203), (7, 80), (8, 181)] {
        desk.send(raw(address, value)).await;
    }
    desk.expect(&[173, 91, 203, 240, 160, 64, 80, 181]).await;
    for (command, [red, green, blue, amber]) in [
        (json!({"SetMaster": {"level": 128}}), [120, 80, 32, 40]),
        (json!({"Blackout": {"on": true}}), [0, 0, 0, 0]),
        (json!({"Blackout": {"on": false}}), [120, 80, 32, 40]),
        (json!({"SetMaster": {"level": 255}}), [240, 160, 64, 80]),
    ] {
        desk.send(command).await;
        desk.expect(&[173, 91, 203, red, green, blue, amber, 181])
            .await;
    }
}

/// Pan remains 0x1234. Tilt's fixed positions end at 191, before clockwise spin.
/// At 16 bits the last fixed position spans 0xbf00..0xbfff.
async fn position(channels: usize) {
    let mode = format!("{channels}-Channel");
    let mut desk = Desk::patch(
        "../../fixtures/qlcplus/Stairville",
        "Ball",
        "Stairville",
        "Beam Ball 100 Quad LED",
        &mode,
    )
    .await;
    let mut expected = vec![0; channels];
    expected[channels - 2] = 17; // Scenes/Programmes, No function 0..49
    desk.send(raw(channels - 1, 17)).await;
    for (tilt, high, low) in [
        (0, 0x00, 0x00),
        (0x4000, 0x30, 0x00),
        (0x8000, 0x60, 0x00),
        (0xc000, 0x90, 0x00),
        (0xffff, 0xbf, 0xff),
    ] {
        desk.send(json!({"SetProperty":{"target":{"Light":{"light":1}},
                  "value":{"Position":{"pan":0x1234,"tilt":tilt}}}}))
            .await;
        if channels == 49 {
            expected[..4].copy_from_slice(&[0x12, 0x34, high, low]);
        } else {
            expected[..2].copy_from_slice(&[0x12, high]);
        }
        desk.expect(&expected).await;
    }

    // The typed XY control stops at the boundary. An explicit raw hold can still
    // enter the fixture's clockwise spin band (192..222), leaving the fine intact.
    let coarse = if channels == 49 { 3 } else { 2 };
    desk.send(raw(coarse, 205)).await;
    expected[coarse - 1] = 205;
    desk.expect(&expected).await;
    desk.send(json!({"ReleaseChannel": {"channel": {"universe": 1, "address": coarse}}}))
        .await;
    expected[coarse - 1] = 191;
    desk.expect(&expected).await;
}

#[tokio::test]
async fn beam_ball_position_never_selects_spin_in_15_channels() {
    position(15).await;
}

#[tokio::test]
async fn beam_ball_position_never_selects_spin_in_49_channels() {
    position(49).await;
}

#[tokio::test]
async fn selecting_and_sweeping_the_hero_strobe_band_sends_its_endpoints_and_interior() {
    let file = include_bytes!(
        "../../../../fixtures/qlcplus/Varytec/Varytec-Hero-Spot-Wash-140-2in1-RGBW+W.qxf"
    );
    let fixture = fixture_library::parse("Hero.qxf", file).unwrap();
    let mode = fixture
        .modes
        .iter()
        .find(|mode| mode.name == "12 Channel")
        .unwrap();
    let lowered = lower(mode, 0, 512).unwrap();
    let (at, slot) = lowered
        .compounds
        .iter()
        .find_map(|c| {
            let Shape::Slot { at, slots } = &c.shape else {
                return None;
            };
            slots
                .iter()
                .find(|s| s.label == "Spot: Stroboscope, increasing speed")
                .map(|s| (*at, s))
        })
        .expect("the QXF strobe band can be selected");
    let mut desk = Desk::patch(
        "../../fixtures/qlcplus/Varytec",
        "Hero",
        "Varytec",
        "Hero Spot Wash 140 2in1 RGBW+W",
        "12 Channel",
    )
    .await;
    let mut expected = [0; 12];
    expected[..2].fill(128); // the middle of Pan and Tilt
    desk.send(raw(12, 17)).await;
    expected[11] = 17; // Reset, No function 0..229
    // Selecting the named band takes its midpoint. The same band's slider then
    // spans every rate between its endpoints with the public channel conversion.
    let address = at as usize + 1;
    desk.send(raw(address, slot.byte)).await;
    expected[3] = 130;
    desk.expect(&expected).await;
    let sweep = slot.sweep.expect("this strobe band has a variable rate");
    for (level, wanted) in [
        (0, 10),
        (0x4000, 70),
        (0x8000, 130),
        (0xc000, 190),
        (0xffff, 250),
    ] {
        let byte = u8::try_from(to_native(level, sweep, Width::Byte)).unwrap();
        desk.send(raw(address, byte)).await;
        expected[3] = wanted;
        desk.expect(&expected).await;
    }
}
