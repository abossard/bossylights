//! From the unit tests of `model/light`, through the public API.

use engine_core::*;


#[test]
fn a_light_has_only_what_it_was_given() {
    let red = Rgb {
        red: u16::MAX,
        ..Rgb::BLACK
    };
    // (light, property, has)
    let cases = [
        (Light::DARK, Property::Colour, false),
        (
            Light {
                colour: Some(Rgb::BLACK),
                ..Light::DARK
            },
            Property::Colour,
            true,
        ),
        (
            Light {
                intensity: Some(0),
                ..Light::DARK
            },
            Property::Intensity,
            true,
        ),
        (
            Light {
                colour: Some(red),
                ..Light::DARK
            },
            Property::Intensity,
            false,
        ),
        (
            Light {
                position: Some(Position { pan: 1, tilt: 2 }),
                ..Light::DARK
            },
            Property::Position,
            true,
        ),
        (
            Light {
                zoom: Some(0),
                ..Light::DARK
            },
            Property::Zoom,
            true,
        ),
        (
            Light {
                gobos: [None, Some(2), None],
                ..Light::DARK
            },
            Property::Gobo(Wheel::new(2).unwrap()),
            true,
        ),
        (
            Light {
                gobos: [None, Some(2), None],
                ..Light::DARK
            },
            Property::Gobo(Wheel::new(1).unwrap()),
            false,
        ),
    ];
    for (light, property, has) in cases {
        assert_eq!(light.has(property), has, "{light:?} {property:?}");
    }
}

#[test]
fn a_value_is_one_property_and_nothing_else() {
    let values = [
        Value::Intensity(0),
        Value::Colour(Rgb::BLACK),
        Value::Position(Position { pan: 1, tilt: 2 }),
        Value::Zoom(3),
        Value::Gobo(Gobo {
            wheel: Wheel::new(1).unwrap(),
            slot: 2,
        }),
        Value::Gobo(Gobo {
            wheel: Wheel::new(2).unwrap(),
            slot: 2,
        }),
        Value::Gobo(Gobo {
            wheel: Wheel::new(3).unwrap(),
            slot: 2,
        }),
    ];
    for (value, property) in values.into_iter().zip(Property::ALL) {
        assert_eq!(value.property(), property, "{value:?}");
        for other in Property::ALL {
            assert_eq!(
                value.light().has(other),
                other == property,
                "{value:?} {other:?}"
            );
        }
    }
}

#[test]
fn with_takes_one_property_and_its_absence() {
    let from = Light {
        intensity: Some(7),
        colour: Some(Rgb::BLACK),
        gobos: [Some(4), None, Some(6)],
        ..Light::DARK
    };
    let base = Light {
        intensity: Some(1),
        zoom: Some(3),
        gobos: [None, Some(5), Some(1)],
        ..Light::DARK
    };
    for property in Property::ALL {
        let got = base.with(property, &from);
        for other in Property::ALL {
            let source = if other == property { &from } else { &base };
            // the value of `other` alone: wheel 3 holds 6, not 1
            let only = |light: &Light| Light::DARK.with(other, light);
            assert_eq!(only(&got), only(source), "{property:?} {other:?}");
        }
    }
    assert_eq!(base.with(Property::Intensity, &from).intensity, Some(7));
    assert_eq!(base.with(Property::Zoom, &from).zoom, None);
}
