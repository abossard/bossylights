
struct HoldFirstFrame {
    ddp: Box<dyn engine::Device>,
    gate: Option<(mpsc::Sender<()>, mpsc::Receiver<()>)>,
}

impl engine::Device for HoldFirstFrame {
    fn take(&mut self, frame: &[u8]) -> Outcome {
        if let Some((entered, release)) = self.gate.take() {
            entered.send(()).unwrap();
            release
                .recv_timeout(HANG_GUARD)
                .expect("hang: the test did not release the first frame");
        }
        self.ddp.take(frame)
    }
}

#[test]
fn an_accepted_reroute_sends_only_the_newest_queued_old_frame_first() {
    let socket = UdpSocket::bind("127.0.0.1:0").unwrap();
    socket.set_read_timeout(Some(HANG_GUARD)).unwrap();
    let SocketAddr::V4(address) = socket.local_addr().unwrap() else {
        unreachable!("bound to IPv4 loopback");
    };
    let kind = OutputKind::Ddp {
        address,
        color: Color::Rgb,
    };
    let (entered, taking) = mpsc::channel();
    let (release, wait) = mpsc::channel();
    let mut gate = Some((entered, wait));
    let (record, completed) = mpsc::sync_channel(3);
    let open = Box::new(move |kind| {
        Ok(Box::new(HoldFirstFrame {
            ddp: Box::new(RecordSend {
                ddp: outputs::open(kind)?,
                record: record.clone(),
            }),
            gate: gate.take(),
        }) as Box<dyn engine::Device>)
    });
    let (_engine, mut sender, mut wakes) =
        Engine::start_stepped(Universes::new(2).unwrap(), open).unwrap();
    wakes.hold().unwrap();
    let set = |first| Command::SetOutput {
        output: OutputNumber::try_from(1).unwrap(),
        kind,
        universes: RunNumbers { first, count: 1 },
        rate: Some(Rate::Sixty),
    };
    let hold = |universe, value| Command::SetChannel {
        channel: ChannelNumbers {
            universe,
            address: 1,
        },
        value,
    };
    let read = || {
        let mut packet = [0; 1500];
        assert_eq!(socket.recv(&mut packet).expect("hang: no packet came"), 520);
        packet[10]
    };
    sender.send(hold(1, 11)).unwrap();
    sender.send(hold(2, 91)).unwrap();
    sender.send(set(1)).unwrap();
    let mut at = wakes.wake().unwrap();
    let first = at;
    taking.recv_timeout(HANG_GUARD).expect("hang: the adapter took no frame");
    // Occupy both remaining lane boxes while the first send is in progress.
    let period = Rate::Sixty.period();
    for marker in [22, 33] {
        sender.send(hold(1, marker)).unwrap();
        at = wakes.wake_at(at + period).unwrap();
    }

    let Begun::Opening(opening) = sender.begin(set(2), &[]).unwrap() else {
        panic!("the shifted run needs a lane");
    };
    at = wakes.wake_at(at + period).unwrap(); // all three old boxes are occupied
    let handoff = sender.publish_output(opening.open()).unwrap().unwrap();
    wakes.wake_at(at).unwrap();
    release.send(()).unwrap();
    assert!(handoff.wait());
    assert_eq!(
        completed.try_iter().collect::<Vec<_>>(),
        [(11, Outcome::Accepted), (33, Outcome::Accepted)],
        "only the in-flight and newest old writes completed at acceptance"
    );
    assert_eq!(read(), 11, "the frame already inside the device finishes");
    assert_eq!(
        read(),
        33,
        "the newest queued old frame finishes before acceptance"
    );

    wakes.wake_at(at + period).unwrap();
    assert_eq!(read(), 91, "the first new send after accepting the edit");

    let events = wakes.events();
    for (due, outcome) in [
        (first, Outcome::Accepted),
        (first + period, Outcome::Dropped),
        (first + 2 * period, Outcome::Accepted),
        (at, Outcome::Dropped),
    ] {
        let finished: Vec<_> = events
            .iter()
            .filter_map(|event| match *event {
                Event::Came {
                    due: when, outcome, ..
                } if when == due => Some(outcome),
                Event::Handed { .. } | Event::Came { .. } | Event::Counted { .. } => None,
            })
            .collect();
        assert_eq!(
            finished,
            [outcome],
            "one outcome for old frame due at {due:?}"
        );
    }
}
