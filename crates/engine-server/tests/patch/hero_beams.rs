//! The original Varytec Hero has a Spot and a Wash with no QXF heads. All addresses
//! below are one-based, with the fixture patched at 1:1.

use super::ddp::{Desk, raw};
use super::until_picture;
use serde_json::{Value, json};

const MODEL: &str = "Hero Spot Wash 140 2in1 RGBW+W";

fn target(light: u16) -> Value {
    json!({"Light": {"light": light}})
}

fn intensity(light: u16, byte: u8) -> Value {
    json!({"SetIntensity": {"target": target(light), "intensity": u16::from(byte) * 257}})
}

fn colour(target: Value, rgb: [u8; 3]) -> Value {
    let [red, green, blue] = rgb.map(|byte| u16::from(byte) * 257);
    json!({"SetColour": {"target": target, "red": red, "green": green, "blue": blue}})
}

struct Addresses {
    spot: usize,
    wash: usize,
    cto: Option<usize>,
    wheel_and_rgbw: Option<(usize, usize)>,
}

async fn check_mode(channels: usize, at: Addresses) {
    let mode = format!("{channels} Channel");
    let mut desk = Desk::patch(
        "../../fixtures/qlcplus/Varytec",
        "Hero",
        "Varytec",
        MODEL,
        &mode,
    )
    .await;

    // Shutters open at 0. Gobo, prism, sequences and reset rest at 0. The Wash macro in
    // 23 Channel bypasses the RGBW at the lower midpoint of "No function" (0..10).
    // Pan and Tilt have no position, so the fixture looks at the middle of both.
    let mut expected = vec![0; channels];
    if channels == 23 {
        [expected[0], expected[2], expected[20]] = [128, 128, 5];
    } else {
        expected[..2].fill(128);
    }
    desk.expect(&expected).await;

    // Shared is light 1, Spot is 2, Wash is 3. CTO is group-only Intensity and
    // must stay at zero while each typed dimmer changes, before any raw hold masks it.
    for (light, address, byte) in [(2, at.spot, 203), (3, at.wash, 57), (2, at.spot, 0)] {
        desk.send(intensity(light, byte)).await;
        expected[address - 1] = byte;
        if let (3, Some((_, rgbw))) = (light, at.wheel_and_rgbw) {
            expected[rgbw + 2] = 255; // the Wash has an intensity and no colour, so it is white
        }
        desk.expect(&expected).await;
    }
    if let Some(cto) = at.cto {
        // Even the shared motion target's intensity must leave this channel alone.
        desk.send(intensity(1, 149)).await;
        desk.expect(&expected).await;
        desk.send(raw(cto, 137)).await;
        expected[cto - 1] = 137;
        desk.expect(&expected).await;
        desk.send(json!({"ReleaseChannel": {"channel": {"universe": 1, "address": cto}}}))
            .await;
        expected[cto - 1] = 0;
        desk.expect(&expected).await;
    }
    if let Some((wheel, rgbw)) = at.wheel_and_rgbw {
        desk.send(intensity(2, 203)).await;
        expected[at.spot - 1] = 203;
        // Red 14..22 -> 18; Blue 68..76 -> 72. Selecting White (0..4) gives 2.
        // Releasing the wheel returns to its unheld default, 0 in that same white band.
        // Each colour change leaves the other beam's bytes alone in that same frame.
        let release_spot = json!({"ReleaseColour": {"target": target(2)}});
        for (request, spot_byte, wash_bytes) in [
            (colour(target(2), [255, 0, 0]), 18, [0, 0, 0, 255]),
            (colour(target(3), [93, 17, 61]), 18, [76, 0, 44, 17]),
            (colour(target(2), [0, 0, 255]), 72, [76, 0, 44, 17]),
            (colour(target(3), [11, 53, 89]), 72, [0, 42, 78, 11]),
            (colour(target(2), [255, 255, 255]), 2, [0, 42, 78, 11]),
            (release_spot, 0, [0, 42, 78, 11]),
        ] {
            desk.send(request).await;
            expected[wheel - 1] = spot_byte;
            expected[rgbw - 1..rgbw + 3].copy_from_slice(&wash_bytes);
            desk.expect(&expected).await;
        }

        // Wash mixes this colour. The wheel of the Spot does not have it, so the Spot
        // goes to the nearest colour of its wheel: Red, 18 (Q13).
        let fixture = json!({"Fixture": {"fixture": 1}});
        desk.send(colour(fixture, [93, 17, 61])).await;
        expected[wheel - 1] = 18;
        expected[rgbw - 1..rgbw + 3].copy_from_slice(&[76, 0, 44, 17]);
        desk.expect(&expected).await;
    } else {
        // In 12 Channel the Wash selects its own macro at channel 9. Red spans
        // 11..20, whose lower midpoint is 15. Releasing returns to "No function".
        let release_wash = json!({"ReleaseColour": {"target": target(3)}});
        for (request, byte) in [(colour(target(3), [255, 0, 0]), 15), (release_wash, 0)] {
            desk.send(request).await;
            expected[8] = byte;
            desk.expect(&expected).await;
        }
    }
    until_picture(
        &mut desk.socket,
        "patch",
        &json!([{
            "fixture": 1, "name": "Hero", "maker": "Varytec", "model": MODEL, "mode": mode,
            "universe": 1, "address": 1, "channels": channels, "first": 1, "lights": 3, "layout": null,
        }]),
    )
    .await;
}

#[tokio::test]
async fn hero_12_has_independent_dimmers_and_colour_temperature() {
    check_mode(
        12,
        Addresses {
            spot: 3,
            wash: 6,
            cto: Some(8),
            wheel_and_rgbw: None,
        },
    )
    .await;
}

#[tokio::test]
async fn hero_16_has_independent_dimmers_and_wheel_beside_rgbw() {
    check_mode(
        16,
        Addresses {
            spot: 3,
            wash: 11,
            cto: None,
            wheel_and_rgbw: Some((5, 13)),
        },
    )
    .await;
}

#[tokio::test]
async fn hero_23_has_independent_dimmers_wheel_rgbw_and_colour_temperature() {
    check_mode(
        23,
        Addresses {
            spot: 6,
            wash: 14,
            cto: Some(20),
            wheel_and_rgbw: Some((8, 16)),
        },
    )
    .await;
}
