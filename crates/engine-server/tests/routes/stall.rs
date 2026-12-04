/// #531: after a stall of more than 11 periods, two outputs of one rate send on the grid
/// they were on, in one wake: the first grid point after the stall.
#[test]
fn after_a_stall_two_outputs_of_one_rate_send_on_their_grid() {
    let (first, one) = ddp(Color::Rgb);
    let (second, two) = ddp(Color::Rgb);
    let (_engine, mut sender, mut wakes) = start(Box::new(outputs::open));
    hold(&mut sender, 0, 11);
    hold(&mut sender, 512, 22);
    for (number, kind) in [(1, one), (2, two)] {
        sender
            .send(Command::SetOutput {
                output: output(number),
                kind,
                universes: RunNumbers {
                    first: u16::from(number),
                    count: 1,
                },
                rate: Some(Rate::Sixty),
            })
            .unwrap();
    }
    let p = Rate::Sixty.period();
    let mut wake = |at: Option<Duration>| {
        let woke = at.map_or_else(|| wakes.wake(), |at| wakes.wake_at(at)).unwrap();
        let handed: Vec<_> = wakes
            .events()
            .into_iter()
            .filter_map(|event| match event {
                Event::Handed { output, due, .. } => Some((output, due)),
                Event::Came { .. } | Event::Counted { .. } => None,
            })
            .collect();
        for (socket, level) in [(&first, 11), (&second, 22)] {
            assert_eq!(packet(socket, 0x41, 0x0B, 0, 510).2[0], level);
        }
        (woke, handed)
    };
    let both = |due| vec![(output(1), due), (output(2), due)];

    // (the wake asked for, or a late one; its time and what it hands, from the first wake)
    let (start, handed) = wake(None);
    assert_eq!(handed, both(start), "both join one grid");
    let stall = start + p + p * 41 / 2; // 20.5 periods after the next frame
    assert_eq!(wake(Some(stall)), (stall, both(start + p)));
    assert_eq!(wake(None), (start + p * 22, both(start + p * 22)));
}
