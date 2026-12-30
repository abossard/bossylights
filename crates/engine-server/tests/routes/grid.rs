fn grid_output(number: u16, kind: OutputKind, first: u16, rate: Rate) -> Command {
    Command::SetOutput {
        output: output(number),
        kind,
        universes: UniverseSet::run(first, 1),
        rate: Some(rate),
    }
}

fn grid_hands(wakes: &mut Wakes, number: u16) -> Vec<Duration> {
    grid_due(&wakes.events(), number).collect()
}

fn grid_due(events: &[Event], number: u16) -> impl Iterator<Item = Duration> + '_ {
    events.iter().filter_map(move |event| match *event {
        Event::Handed {
            output: id, due, ..
        } if id == output(number) => Some(due),
        Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => None,
    })
}

/// W3: the first frame of the added output joins the new grid even in a late wake.
#[test]
fn an_output_added_during_a_switch_to_its_rate_joins_the_switching_grid() {
    let (first, kind) = ddp(Color::Rgb);
    let (second, added) = ddp(Color::Rgb);
    let (mut engine, mut sender, mut wakes) = start(Box::new(outputs::open));
    hold(&mut sender, 0, 11);
    hold(&mut sender, 512, 12);
    hold(&mut sender, 1024, 13);
    sender.send(grid_output(1, kind, 1, Rate::Thirty)).unwrap();
    wakes.wake().unwrap();
    assert_eq!(packet(&first, 0x41, 0x0B, 0, 510).2[0], 11);

    let Begun::Opening(switch) = sender
        .begin(grid_output(1, kind, 2, Rate::Sixty), &[])
        .unwrap()
    else {
        panic!("a shifted run needs a new lane");
    };
    wakes.wake().unwrap();
    let handoff = sender.publish_output(switch.open()).unwrap().unwrap();
    assert_eq!(wakes.wake().unwrap(), Duration::from_nanos(89_393_938));

    let Begun::Opening(open) = sender
        .begin(grid_output(2, added, 3, Rate::Sixty), &[])
        .unwrap()
    else {
        panic!("a new output needs a device");
    };
    sender.finish(open.open()).unwrap();
    let _ = wakes.events();
    engine.latest();

    wakes.wake_at(Duration::from_nanos(109_060_604)).unwrap();
    let events = wakes.events();
    let handed: Vec<_> = grid_due(&events, 2).collect();
    assert_eq!(packet(&second, 0x41, 0x0B, 0, 510).2[0], 13);
    let visible = engine.latest().output(output(1)).unwrap();
    let run = sender.project_for_snapshot().universes_at(engine.latest(), output(1)).unwrap();
    assert_eq!(run.iter().next(), Some(1), "old run until T9");
    assert!(visible.runs_at(Rate::Thirty), "old rate until T9");
    assert!(handoff.wait(), "T8");
    wakes.wake().unwrap();
    assert_eq!(handed, [Duration::from_nanos(106_060_604)], "W3");
    assert_eq!(
        handed,
        grid_due(&events, 1).collect::<Vec<_>>(),
        "W3: one grid"
    );
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum GridEdit {
    Add,
    Keep,
    Move,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum GridOrder {
    OnTime,
    Together,
    TogetherLate,
    AtVisibility,
    TwoSwitches,
    Stalls,
}

// The table in the plan gives these times in ns. The test does not obtain its
// expected deadlines from the tick's wake time or from another output.
struct GridRow {
    name: &'static str,
    switch: (Rate, Rate),
    settled: bool,
    second_at_sixty: bool,
    edit: GridEdit,
    order: GridOrder,
    event_at: u64,
    first_due: u64,
}

#[test]
fn an_output_set_during_a_switch_goes_out_on_the_served_grid() {
    use GridEdit::{Add, Keep, Move};
    use GridOrder::{AtVisibility, OnTime, Stalls, Together, TogetherLate, TwoSwitches};
    use Rate::{FortyFour, Sixty, Thirty};
    let mut rows = Vec::new();
    for (name, switch, settled, second_at_sixty, edits, event_times, due) in [
        (
            "N",
            (Thirty, FortyFour),
            false,
            false,
            &[Add, Keep, Move][..],
            [168_181_816, 145_454_544],
            None,
        ),
        (
            "S",
            (Thirty, FortyFour),
            true,
            false,
            &[Add, Keep, Move],
            [133_333_332; 2],
            Some(133_333_332),
        ),
        (
            "P",
            (Thirty, Sixty),
            false,
            false,
            &[Keep, Move],
            [149_999_998; 2],
            Some(149_999_998),
        ),
        (
            "S+P",
            (Thirty, Sixty),
            true,
            false,
            &[Add, Keep, Move],
            [149_999_998; 2],
            Some(149_999_998),
        ),
        (
            "K",
            (Sixty, Sixty),
            false,
            false,
            &[Add, Keep, Move],
            [149_999_998; 2],
            Some(149_999_998),
        ),
        (
            "L",
            (Sixty, Thirty),
            false,
            false,
            &[Add, Keep, Move],
            [199_999_999, 200_000_000],
            None,
        ),
        (
            "S+L",
            (Sixty, Thirty),
            true,
            false,
            &[Add, Keep, Move],
            [149_999_998; 2],
            Some(149_999_998),
        ),
        (
            "K0",
            (Sixty, Sixty),
            false,
            true,
            &[Keep],
            [149_999_998; 2],
            Some(149_999_998),
        ),
        (
            "SL0",
            (Sixty, Thirty),
            false,
            true,
            &[Keep],
            [149_999_998; 2],
            Some(149_999_998),
        ),
    ] {
        for &edit in edits {
            let event_at = event_times[usize::from(edit != Add)];
            rows.push(GridRow {
                name,
                switch,
                settled,
                second_at_sixty,
                edit,
                order: OnTime,
                event_at,
                first_due: due.unwrap_or(event_at),
            });
        }
    }
    assert_eq!(rows.len(), 22);
    for (name, switch, order, event_at, first_due) in [
        ("W1-P", (Thirty, Sixty), Together, 100_000_000, 100_000_000),
        (
            "W1-L",
            (Sixty, Thirty),
            TogetherLate,
            103_000_000,
            103_000_000,
        ),
        (
            "W4-P",
            (Thirty, Sixty),
            AtVisibility,
            136_333_332,
            133_333_332,
        ),
        (
            "W4-L",
            (Sixty, Thirty),
            AtVisibility,
            169_666_667,
            169_666_667,
        ),
        ("W5", (Thirty, Sixty), TwoSwitches, 154_999_998, 149_999_998),
        ("W6", (Thirty, Sixty), Stalls, 458_333_319, 116_666_666),
    ] {
        rows.push(GridRow {
            name,
            switch,
            settled: false,
            second_at_sixty: false,
            edit: Keep,
            order,
            event_at,
            first_due,
        });
    }
    let failures: Vec<_> = rows.into_iter().filter_map(check_grid_row).collect();
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

fn grid_open(sender: &mut Sender, command: Command) -> engine::Opening {
    let Begun::Opening(open) = sender.begin(command, &[]).unwrap() else {
        panic!("a new or shifted run needs an opening");
    };
    open
}

fn grid_packet(socket: &UdpSocket, byte: u8) {
    assert_eq!(packet(socket, 0x41, 0x0B, 0, 510).2[0], byte);
}

fn grid_drain(wakes: &mut Wakes, socket: &UdpSocket) {
    for _ in grid_hands(wakes, 2) {
        grid_packet(socket, 13);
    }
}

fn check_grid_row(row: GridRow) -> Option<String> {
    use GridEdit::{Add, Keep, Move};
    use GridOrder::{AtVisibility, OnTime, Stalls, Together, TogetherLate, TwoSwitches};
    use Rate::{Sixty, Thirty};
    let (_first, one) = ddp(Color::Rgb);
    let (second, two) = ddp(Color::Rgb);
    let (_third, three) = ddp(Color::Rgb);
    let (_fourth, four) = ddp(Color::Rgb);
    let (mut engine, mut sender, mut wakes) = start(Box::new(outputs::open));
    for (index, byte) in [(0, 11), (512, 12), (1024, 13), (1536, 14)] {
        hold(&mut sender, index, byte);
    }
    let (old, new) = row.switch;
    let initial_second = if row.second_at_sixty { Sixty } else { Thirty };
    sender.send(grid_output(1, one, 1, old)).unwrap();
    if row.edit != Add {
        sender.send(grid_output(2, two, 3, initial_second)).unwrap();
    }
    if row.settled {
        sender.send(grid_output(3, three, 4, Sixty)).unwrap();
    }
    if row.order == TwoSwitches {
        sender.send(grid_output(4, four, 1, Thirty)).unwrap();
    }
    let ns = Duration::from_nanos;
    let start_at = if old == Sixty || row.settled {
        66_666_668
    } else {
        33_333_334
    };
    wakes.wake_at(ns(start_at)).unwrap();
    grid_drain(&mut wakes, &second);
    let switch = grid_open(&mut sender, grid_output(1, one, 2, new));
    wakes.wake().unwrap(); // the probe for the shifted run
    grid_drain(&mut wakes, &second);
    let mut held = sender.publish_output(switch.open()).unwrap();
    assert!(held.is_some(), "T6 must go through a cutover");

    if !matches!(row.order, Together | TogetherLate) {
        assert_eq!(wakes.wake().unwrap(), ns(100_000_000), "{} T6", row.name);
        grid_drain(&mut wakes, &second);
    }
    let mut fourth = None;
    match row.order {
        OnTime => {
            wakes.wake().unwrap();
            grid_drain(&mut wakes, &second);
        }
        AtVisibility => {
            wakes.wake().unwrap();
            grid_drain(&mut wakes, &second);
            assert!(held.take().unwrap().wait(), "T8");
        }
        TwoSwitches => {
            let opening = grid_open(&mut sender, grid_output(4, four, 2, Sixty));
            wakes.wake().unwrap();
            grid_drain(&mut wakes, &second);
            let fourth_handoff = sender.publish_output(opening.open()).unwrap().unwrap();
            wakes.wake_at(ns(136_333_332)).unwrap();
            let events = wakes.events();
            let fourth_due = grid_due(&events, 4).next();
            for event in events {
                if matches!(event, Event::Handed { output: id, .. } if id == output(2)) {
                    grid_packet(&second, 13);
                }
            }
            // Finish the remaining steps even on a split grid so the test reports all red rows.
            fourth = Some((fourth_handoff, fourth_due));
        }
        Stalls | Together | TogetherLate => {}
    }
    if row.order == OnTime && row.edit != Move {
        wakes.wake().unwrap();
        grid_drain(&mut wakes, &second);
    }
    let edit = grid_output(2, two, if row.edit == Move { 4 } else { 3 }, Sixty);
    let second_handoff = match row.edit {
        Add => {
            let opened = grid_open(&mut sender, edit).open();
            sender.finish(opened).unwrap();
            None
        }
        Keep => {
            hold(&mut sender, 1024, 15);
            sender.send(edit).unwrap();
            None
        }
        Move => {
            let opening = grid_open(&mut sender, edit);
            wakes.wake().unwrap();
            grid_drain(&mut wakes, &second);
            sender.publish_output(opening.open()).unwrap()
        }
    };
    engine.latest();
    let actual_at = if matches!(row.order, OnTime | Together) {
        wakes.wake().unwrap()
    } else {
        wakes.wake_at(ns(row.event_at)).unwrap()
    };
    let visible = engine.latest().output(output(1)).unwrap();
    if row.order != AtVisibility {
        let run = sender.project_for_snapshot().universes_at(engine.latest(), output(1)).unwrap();
        assert_eq!(
            run.iter().next(),
            Some(1),
            "{} {:?}: old run until T9",
            row.name,
            row.edit
        );
        assert!(
            visible.runs_at(old),
            "{} {:?}: old rate until T9",
            row.name,
            row.edit
        );
    }
    let mut hands = wakes.events();
    if row.order == Stalls {
        wakes.wake_at(ns(808_333_305)).unwrap();
        hands.extend(wakes.events());
    }
    for _ in 0..8 {
        wakes.wake().unwrap();
        hands.extend(wakes.events());
    }
    let dues: Vec<_> = grid_due(&hands, 2).collect();
    let peer = match row.name {
        "S" | "S+L" | "S+P" => Some(3),
        "P" | "K" | "K0" | "W1-P" | "W4-P" | "W5" | "W6" => Some(1),
        _ => None,
    };
    let on_peer_grid = peer.is_none_or(|number| {
        let peer_dues: Vec<_> = grid_due(&hands, number).collect();
        dues.iter().all(|due| peer_dues.contains(due))
    });
    let (fourth, fourth_due) = fourth.unzip();
    for handoff in [held, second_handoff, fourth].into_iter().flatten() {
        assert!(handoff.wait(), "T8");
    }
    let expected = if row.order == Stalls {
        [116_666_666, 466_666_652, 816_666_638].map(ns)
    } else {
        [0, 1, 2].map(|offset| ns(row.first_due + 16_666_666 * offset))
    };
    engine.latest();
    wakes.wake().unwrap(); // T9: the shifted output can send to its receiver.
    let visible = engine.latest().output(output(1)).unwrap();
    let run = sender.project_for_snapshot().universes_at(engine.latest(), output(1)).unwrap();
    assert_eq!(
        run.iter().next(),
        Some(2),
        "{} {:?}: new run at T9",
        row.name,
        row.edit
    );
    assert!(
        visible.runs_at(new),
        "{} {:?}: new rate at T9",
        row.name,
        row.edit
    );
    grid_packet(
        &second,
        match row.edit {
            Add => 13,
            Keep => 15,
            Move => 14,
        },
    );
    let right_fourth = row.order != TwoSwitches || fourth_due == Some(Some(ns(133_333_332)));
    (actual_at != ns(row.event_at) || dues.get(..3) != Some(&expected[..]) || !right_fourth || !on_peer_grid)
        .then(|| format!("{} {:?}: wake {actual_at:?} (expected {:?}), first dues {:?} (expected {expected:?}), output 4 due {fourth_due:?}, on peer grid {on_peer_grid}", row.name, row.edit, ns(row.event_at), dues.get(..3).unwrap_or(&dues)))
}
