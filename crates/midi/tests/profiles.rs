//! The MIDI profiles that are in the program.

use midi::Profiles;
use std::collections::BTreeSet;

#[test]
fn each_profile_of_the_program_is_read_and_a_port_gets_the_one_that_fits_best() {
    let profiles = Profiles::default();
    let names: BTreeSet<&str> = profiles.iter().map(|each| each.name.as_str()).collect();
    assert_eq!(
        names.len(),
        35,
        "2 with a drawing, 32 of QLC+ and Generic MIDI"
    );
    for profile in profiles.iter() {
        let controls: BTreeSet<&str> = (profile.controls.iter())
            .map(|each| each.name.as_str())
            .collect();
        assert_eq!(controls.len(), profile.controls.len(), "{}", profile.name);
    }
    for (port, name) in [
        ("APC mini mk2 Control", "APC mini mk2"),
        ("APC MINI", "APC Mini"),
        ("Launchpad Mini MK3 LPMiniMK3 MIDI", "Launchpad Mini MK3"),
        ("BCF2000 Port 1", "BCF2000"),
        ("Foo Box", "Generic MIDI"),
    ] {
        assert_eq!(profiles.proposed(port).name, name, "{port}");
    }
}
