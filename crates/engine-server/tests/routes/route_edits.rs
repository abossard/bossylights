#[test]
fn a_returning_usb_port_sends_only_the_run_accepted_while_it_was_lost() {
    let kind = OutputKind::DmxUsbPro {
        adapter: Adapter::FIRST,
    };
    let (find, mut fake) = usb::Fake::new(true);
    let mut find = Some(find);
    let (monitor, opened) = mpsc::channel();
    let (_engine, mut sender, wakes) = start(Box::new(move |_| {
        let pro = DmxUsbPro::open(find.take().ok_or(std::io::ErrorKind::AddrInUse)?)?;
        monitor.send(pro.lost_with()).unwrap();
        Ok(Box::new(pro))
    }));
    let set = |first| Command::SetOutput {
        output: output(1),
        kind,
        universes: UniverseSet::run(first, 1),
        rate: None,
    };
    hold(&mut sender, 0, 11);
    hold(&mut sender, 512, 91);
    sender.send(set(1)).unwrap();
    let lost = opened.recv().unwrap();
    fake.plugged().store(false, Ordering::Release);
    drop(fake.next_end());
    // The engine sees the loss at a failed write. Its frame is of the old route.
    while lost.get().is_none() {
        wakes.wake().unwrap();
    }
    let Begun::Opening(restart) = sender.begin(set(2), &[]).unwrap() else {
        panic!("a shifted route needs a new lane");
    };
    wakes.wake().unwrap();
    sender.finish(restart.open()).unwrap();

    fake.plugged().store(true, Ordering::Release);
    let mut end = fake.next_end();
    wakes.run();
    assert_eq!(usb::read_message(&mut end)[5], 91);
}

#[test]
fn a_patch_during_an_open_goes_where_the_new_route_sends_it() {
    let (_engine, mut sender, wakes) = start(Box::new(outputs::open));
    let (socket, kind) = ddp(Color::Rgbw);
    let set = |first, count| Command::SetOutput {
        output: output(1),
        kind,
        universes: UniverseSet::run(first, count),
        rate: None,
    };
    sender.send(set(1, 2)).unwrap();
    let Begun::Opening(opening) = sender.begin(set(2, 3), &[]).unwrap() else {
        panic!("a run of a new length must restart");
    };
    // The open drops universe 1, moves universe 2 from byte 512 to 0 and adds universe 3.
    for universe in 1..=3 {
        let strip = Command::PatchStrip {
            name: Text::new("Pixel").unwrap(),
            pixels: Pixels::try_from(1).unwrap(),
            color: Color::Rgbw,
            at: ChannelNumbers {
                universe,
                address: 1,
            },
        };
        sender.send(strip).unwrap();
        hold(&mut sender, (universe - 1) * 512, 90 + universe as u8);
    }
    wakes.wake().unwrap();
    sender.finish(opening.open()).unwrap();
    common::arrived(&socket);
    wakes.wake().unwrap();
    let payload = packet(&socket, 0x40, 0x1B, 0, 1440).2;
    assert_eq!([payload[0], payload[512]], [92, 93]);
}

#[test]
fn a_ddp_output_and_its_usb_mirror_carry_the_same_channel_values() {
    let (_engine, mut sender, wakes) = start(Box::new(outputs::open));
    let (socket, kind) = ddp(Color::Rgbw);
    let mut row = [0; 512];
    // Fill the row before attaching the outputs. A wake after each hold keeps the queue empty.
    for (index, value) in (0u16..).zip(&mut row) {
        *value = (index % 251 + 1) as u8;
        hold(&mut sender, index, *value);
        wakes.wake().unwrap();
    }
    let mut end = attach_usb(&mut sender, 1);
    attach_ddp(&mut sender, kind, 1);
    wakes.wake().unwrap();
    let (_, _, payload) = packet(&socket, 0x41, 0x1B, 0, 512);
    let message = usb::read_message(&mut end);
    assert_eq!(message[5..517], row);
    assert_eq!(payload, row);
}
