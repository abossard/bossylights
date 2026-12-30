#[test]
fn one_rgb_universe_hands_the_device_a_510_byte_box() {
    struct Measured {
        ddp: Box<dyn outputs::Device>,
        length: Arc<AtomicUsize>,
    }

    impl outputs::Device for Measured {
        fn take(&mut self, bytes: &[u8]) -> Outcome {
            self.length.store(bytes.len(), Ordering::Release);
            self.ddp.take(bytes)
        }
    }

    let (socket, kind) = ddp(Color::Rgb);
    let length = Arc::new(AtomicUsize::new(0));
    let (_engine, mut sender, wakes) = start(Box::new({
        let length = Arc::clone(&length);
        move |kind| {
            Ok(Box::new(Measured {
                ddp: outputs::open(kind)?,
                length: Arc::clone(&length),
            }))
        }
    }));
    sender.send(universes(kind, [1])).unwrap();
    hold(&mut sender, 509, 91);
    wakes.wake().unwrap();
    assert_eq!(packet(&socket, 0x41, 0x0B, 0, 510).2[509], 91);
    assert_eq!(length.load(Ordering::Acquire), 510);
}

#[test]
fn a_panel_with_full_pixels_forms_one_packet_without_padding() {
    let (_engine, mut sender, mut wakes) = start(Box::new(outputs::open));
    let (socket, kind) = ddp(Color::Rgb);
    sender.send(universes(kind, [1, 2])).unwrap();
    let panel = Command::PatchPanel {
        name: Text::new("Panel").unwrap(),
        panel: engine_core::Panel {
            columns: Pixels::try_from(20).unwrap(),
            rows: Pixels::try_from(10).unwrap(),
            color: engine_core::PixelOrder::Rgb,
            wiring: engine_core::Wiring {
                split: engine_core::Split::FullPixels,
                ..Default::default()
            },
        },
        at: ChannelNumbers {
            universe: 1,
            address: 1,
        },
        quantity: std::num::NonZeroU16::MIN,
        into: None,
        number: None,
        naming: Naming::Group,
    };
    sender.send(panel).unwrap();
    // The last pixel of universe 1 ends at channel 510. Channels 511 and 512 are free.
    for (index, value) in [(0, 11), (509, 22), (510, 99), (511, 99), (512, 33), (601, 44)] {
        hold(&mut sender, index, value);
    }
    let at = wakes.wake().unwrap();
    let (_, _, payload) = packet(&socket, 0x41, 0x0B, 0, 1023);
    let mut expected = vec![0; 1023];
    for (index, value) in [(0, 11), (509, 22), (510, 33), (599, 44)] {
        expected[index] = value;
    }
    assert_eq!(payload, expected);
    no_more_packets(&socket, &mut wakes, at);
}

#[test]
fn a_routed_rgb_frame_keeps_its_sequence_across_the_packet_boundary() {
    let (_engine, mut sender, mut wakes) = start(Box::new(outputs::open));
    let (socket, kind) = ddp(Color::Rgb);
    sender.send(universes(kind, [1, 3, 4])).unwrap();
    let mut expected = vec![0; 1536];
    // (channel of the frame, place in the stream): universe 2 does not go out
    for (index, place, value) in [
        (0, 0, 11),
        (512, 1536, 99),
        (1024, 512, 22),
        (1951, 1439, 33),
        (1952, 1440, 44),
        (2047, 1535, 55),
    ] {
        hold(&mut sender, index, value);
        if let Some(byte) = expected.get_mut(place) {
            *byte = value;
        }
    }
    let at = wakes.wake().unwrap();
    let (source, sequence, head) = packet(&socket, 0x40, 0x0B, 0, 1440);
    let (last_source, last_sequence, tail) = packet(&socket, 0x41, 0x0B, 1440, 96);
    assert_eq!((last_source, last_sequence), (source, sequence));
    assert_eq!([head, tail].concat(), expected);
    no_more_packets(&socket, &mut wakes, at);
}

#[test]
fn the_second_universe_reaches_all_512_usb_slots() {
    let (_engine, mut sender, wakes) = start(Box::new(outputs::open));
    let mut end = attach_usb(&mut sender, 2);
    for (index, value) in [(0, 99), (511, 99), (512, 11), (1023, 55)] {
        hold(&mut sender, index, value);
    }
    wakes.wake().unwrap();
    let message = usb::read_message(&mut end);
    assert_eq!(&message[..5], [0x7E, 6, 1, 2, 0]);
    let mut expected = [0; 512];
    expected[0] = 11;
    expected[511] = 55;
    assert_eq!(&message[5..517], expected);
    assert_eq!(message[517], 0xE7);
}
