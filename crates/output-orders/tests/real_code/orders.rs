//! What a run of the real engine does, what it shows, and in which orders its threads run
//! (@SMALL-REST @OUTPUT-MODEL).

use super::computer::{self, Switch};
use super::port::{Cable, LIT, presses};
use super::product::dmx_usb_pro::{DmxUsbPro, Find};
use super::sync::Mutex;
use super::*;
use output_orders::follow::{Event, Follower};
use output_orders::light::Light;
use output_orders::path::{Limits as Scope, May, OTHER, PRO};
use output_orders::words::{Rule, Seen};
use real::collections::{HashSet, VecDeque};
use real::net::{Ipv4Addr, SocketAddrV4};

/// The runs of each story. More runs try more orders: a story has tens of thousands.
const RUNS: usize = 150;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Loss {
    None,
    /// The adapter is pulled out after a frame that it took.
    Later,
    /// The widget misses the first question, and the adapter is pulled out while the port
    /// thread waits for the answer to question 2.
    AtQuestion,
}

/// What happens in a run, on 3 threads: the operator, the cable, and the end of the engine.
#[derive(Clone, Copy, Debug)]
struct Story {
    presses: u8,
    /// After the first press, the output changes to the other universe on this kind.
    change: Option<usize>,
    loss: Loss,
    /// The engine stops while all this is under way.
    stops_early: bool,
    /// The device ends its route right after this press. So the press comes while the new lane
    /// holds its frames, and the next frame comes when it may send.
    ends_after: Option<u8>,
    /// The story begins with the empty engine, and not when the first device has its frames.
    from_empty: bool,
    /// The device ends by a panic in the `take` of press 1, and then the route changes.
    device_ends: bool,
}

/// What the devices of a run do beside their work.
#[derive(Clone, Copy, Default)]
struct Does {
    ends_after: Option<u8>,
    /// The first device ends by a panic in `take` when the events so far show this.
    panics: Option<fn(&[Event]) -> bool>,
}

/// A device that says what it is offered.
struct Told {
    device: Box<dyn Device>,
    cable: Cable,
    does: Does,
}

impl Device for Told {
    fn limits(&self) -> Limits {
        self.device.limits()
    }
    fn reconnects_itself(&self) -> bool {
        self.device.reconnects_itself()
    }
    fn finish_route(&mut self) {
        self.cable.note(Event::RouteEnds);
        if let Some(press) = self.does.ends_after {
            let pressed = Event::Begins(Seen::Pressed(press));
            self.cable.until(move |seen| seen.contains(&pressed));
        }
        self.device.finish_route();
    }
    fn terminate(&mut self) {
        self.device.terminate();
    }
    fn take(&mut self, stream: &[u8]) -> Outcome {
        self.cable.note(Event::Now(Seen::Offered(presses(stream))));
        if let Some(panics) = self.does.panics {
            let seen = self.cable.seen();
            if panics(&seen) && !seen.contains(&ENDED) {
                self.cable.note(ENDED);
                real::panic::resume_unwind(Box::new("the device ends"));
            }
        }
        let outcome = self.device.take(stream);
        if outcome == Outcome::Accepted {
            self.cable.note(Event::Accepted(presses(stream)));
        }
        outcome
    }
}

fn at_press_1(seen: &[Event]) -> bool {
    seen.last() == Some(&Event::Now(Seen::Offered(1)))
}

/// The device ended by a panic.
const ENDED: Event = Event::Now(Seen::DeviceEnds);

/// A device of the other kind: it has each frame at once.
struct AtOnce(Cable);

impl Device for AtOnce {
    fn reconnects_itself(&self) -> bool {
        true
    }
    fn take(&mut self, stream: &[u8]) -> Outcome {
        computer::point();
        let presses = presses(stream);
        self.0.note(Event::Now(Seen::Took {
            light: OTHER,
            presses,
        }));
        Outcome::Accepted
    }
}

fn kind(light: usize) -> OutputKind {
    if light == PRO {
        OutputKind::DmxUsbPro {
            adapter: Adapter::try_from(1).unwrap(),
        }
    } else {
        let address = SocketAddrV4::new(Ipv4Addr::LOCALHOST, 4048);
        OutputKind::Ddp {
            address,
            color: Color::Rgb,
        }
    }
}

/// `before` runs before each call of the system for the adapter.
fn finder(cable: Cable, before: impl Fn() + Send + 'static) -> Find {
    let mut again = false;
    Box::new(move || {
        before();
        cable.find(real::mem::replace(&mut again, true))
    })
}

/// Opens the devices of a run.
fn opener(cable: Cable, does: Does, before: impl Fn() + Clone + Send + 'static) -> Open {
    Box::new(move |kind| {
        let device: Box<dyn Device> = match kind {
            OutputKind::DmxUsbPro { .. } => {
                Box::new(DmxUsbPro::open(finder(cable.clone(), before.clone()))?)
            }
            OutputKind::Ddp { .. } => Box::new(AtOnce(cable.clone())),
        };
        Ok(Box::new(Told {
            device,
            cable: cable.clone(),
            does,
        }))
    })
}

/// The light in each universe gets this level: 2 channels, held by hand. They follow Blackout.
fn level(sender: &mut Sender, value: u8) {
    for (universe, address) in [(1, 1), (1, 2), (2, 1), (2, 2)] {
        let channel = ChannelNumbers { universe, address };
        sender.send(Command::SetChannel { channel, value }).unwrap();
    }
}

/// The front, shared as the server shares it: one edit at a time, and none after a stop.
struct Front {
    sender: Sender,
    hand: Hand,
    stopped: bool,
}
type Shares = Arc<Mutex<Front>>;

fn start(
    cable: &Cable,
    does: Does,
    before: impl Fn() + Clone + Send + 'static,
) -> (engine::Engine, Shares) {
    let open = opener(cable.clone(), does, before);
    let (engine, mut sender) = engine::Engine::start(Universes::new(2).unwrap(), open).unwrap();
    level(&mut sender, LIT);
    let hand = sender.hand();
    (
        engine,
        Arc::new(
            Front {
                sender,
                hand,
                stopped: false,
            }
            .into(),
        ),
    )
}

/// Press 1 turns Blackout on. Press 2 sets a new level and releases it.
fn press(front: &Shares, cable: &Cable, press: u8) {
    let Front {
        sender,
        hand,
        stopped,
    } = &mut *front.lock().unwrap();
    if *stopped {
        return;
    }
    cable.note(Event::Begins(Seen::Pressed(press)));
    let on = Light::dark(press);
    if !on {
        level(sender, LIT + press);
    }
    sender
        .begin_as(
            *hand,
            Command::Blackout {
                on,
                press: Press::Flash,
            },
            &[],
        )
        .map(drop)
        .unwrap();
    cable.note(Event::Done);
}

/// `edit` and `edited` of the server: admits the edit, then opens the device off the front.
/// `None` when the engine stopped first.
fn set_output(
    front: &Shares,
    cable: &Cable,
    number: u8,
    light: usize,
    universe: u16,
) -> Option<thread::JoinHandle<()>> {
    let output = OutputNumber::try_from(number).unwrap();
    let command = Command::SetOutput {
        output,
        kind: kind(light),
        universes: RunNumbers {
            first: universe,
            count: 1,
        },
        rate: Some(Rate::FortyFour),
    };
    let opening = loop {
        let mut shared = front.lock().unwrap();
        if shared.stopped {
            return None;
        }
        let sender = &mut shared.sender;
        if !sender.cutover_pending(output) {
            cable.note(Event::Begins(Seen::SetOutput {
                other: light == OTHER,
            }));
            if let Ok(begun) = sender.begin(command, &[]) {
                cable.note(Event::Done);
                let Begun::Opening(opening) = begun else {
                    unreachable!("a new route opens a lane")
                };
                break opening;
            }
            cable.note(Event::Refused);
        }
        // An edit of this output is still under way: the operator tries again.
        let before = cable.seen().len();
        drop(shared);
        cable.until(move |seen| seen.len() > before);
    };
    let front = Arc::clone(front);
    Some(thread::start("opener", move || {
        let opened = opening.open();
        let handoff = {
            let mut shared = front.lock().unwrap();
            if shared.stopped {
                return;
            }
            shared.sender.publish_output(opened)
        };
        if let Ok(Some(handoff)) = handoff {
            handoff.wait();
        }
    }))
}

fn took(event: &&Event) -> bool {
    matches!(event, Event::Now(Seen::Took { .. }))
}

fn play(story: Story, cable: &Cable) {
    let (engine, front) = start(
        cable,
        Does {
            ends_after: story.ends_after,
            panics: story.device_ends.then_some(at_press_1),
        },
        || {},
    );
    let first = set_output(&front, cable, 1, PRO, 1).unwrap();
    if !story.from_empty {
        first.join().unwrap();
        cable.until(|seen| seen.iter().any(|event| took(&event)));
        // Every thread of the engine sleeps now: this is `World::first`.
        computer::begin();
    }
    let begin = cable.seen().len();
    let operator = {
        let (front, cable) = (Arc::clone(&front), cable.clone());
        thread::start("operator", move || {
            let mut last = begin;
            for number in 1..=story.presses {
                // After a frame, or while the route ends. An empty engine gets its press at once.
                if !story.from_empty {
                    cable.until(move |seen| {
                        seen[last..].iter().any(|event| {
                            matches!(
                                event,
                                Event::Now(Seen::Offered(_))
                                    | Event::RouteEnds
                                    | Event::Begins(Seen::Stopped)
                            )
                        })
                    });
                }
                last = cable.seen().len();
                press(&front, &cable, number);
                if number == 1
                    && let Some(light) = story.change
                {
                    if story.device_ends {
                        cable.until(|seen| seen.contains(&ENDED));
                    }
                    set_output(&front, &cable, 1, light, 2);
                }
            }
        })
    };
    if story.loss != Loss::None {
        let cable = cable.clone();
        thread::start("cable", move || {
            if story.loss == Loss::Later {
                cable.until(move |seen| seen[begin..].iter().any(|event| took(&event)));
                cable.unplug();
            }
            cable.until(|seen| {
                let mut since = seen
                    .iter()
                    .skip_while(|event| **event != Event::Now(Seen::Unplugged));
                since.any(|event| matches!(event, Event::Now(Seen::Offered(_))))
            });
            cable.plug();
        });
    }
    if story.stops_early {
        cable.until(move |seen| {
            let mut story = seen[begin..].iter();
            story.any(|event| matches!(event, Event::Begins(Seen::SetOutput { .. })))
        });
    } else {
        operator.join().unwrap();
        // Each press arrives, or the run goes round without end.
        let newest = Event::Now(Seen::Took {
            light: story.change.unwrap_or(PRO),
            presses: story.presses,
        });
        cable.until(move |seen| {
            let last = seen.iter().rev().filter(took).take(3);
            last.filter(|event| **event == newest).count() == 3
        });
    }
    stop(&front, cable);
    drop(engine);
    cable.note(Event::Now(Seen::Ended));
}

/// `Api::stopping` of the server.
fn stop(front: &Shares, cable: &Cable) {
    let mut shared = front.lock().unwrap();
    cable.note(Event::Begins(Seen::Stopped));
    shared.sender.stop_outputs();
    shared.stopped = true;
    cable.note(Event::Done);
}

/// The rules that a run breaks, each with the number of the event that breaks it.
fn broken(events: &[Event]) -> Vec<(Rule, usize)> {
    let (mut lights, mut light, mut offered, mut pressed) = ([Light::NEW; 2], PRO, 0, 0);
    let (mut accepted, mut lost) = (None, false);
    let mut stop = None;
    let mut rules = Vec::new();
    for (at, event) in events.iter().enumerate() {
        let rule = match *event {
            Event::Now(Seen::Took { light, presses }) => lights[light].takes(presses, pressed),
            Event::Begins(seen) | Event::Now(seen) => {
                match seen {
                    Seen::Pressed(press) => pressed = press,
                    Seen::SetOutput { other } => {
                        if events.get(at + 1) != Some(&Event::Refused) {
                            light = if other { OTHER } else { PRO };
                        }
                    }
                    Seen::Unplugged => {
                        lights[PRO].unplug();
                        lost = true;
                    }
                    Seen::Plugged => lights[PRO].plugged = true,
                    Seen::Found => lights[PRO].returns(offered),
                    Seen::Offered(presses) => offered = offered.max(presses),
                    Seen::DeviceEnds => lights[light].leaves(),
                    Seen::Stopped => {
                        lights.iter_mut().for_each(Light::stops);
                        stop = Some(at);
                    }
                    Seen::Took { .. } | Seen::Ended => {}
                }
                None
            }
            Event::Accepted(presses) => {
                accepted = Some(presses);
                None
            }
            Event::RouteEnds => {
                // Until the stop is done, the old device can go before the engine stops.
                if light == OTHER
                    && !stop.is_some_and(|stop| events[stop..at].contains(&Event::Done))
                {
                    lights[PRO].leaves();
                }
                None
            }
            Event::Done | Event::Refused => None,
        };
        rules.extend(rule.map(|rule| (rule, at)));
    }
    // With a loss, a frame can be on its way when the adapter goes.
    // A new device that took nothing yet has accepted nothing.
    let last = lights[light].last.or(lights[PRO].last);
    if !lost && accepted != last {
        rules.push((Rule::AcceptedArrives, events.len() - 1));
    }
    rules.extend(
        lights
            .iter()
            .filter_map(Light::ends)
            .map(|rule| (rule, events.len() - 1)),
    );
    rules
}

fn go(
    plan: &[Switch],
    cable: Cable,
    play: impl FnOnce(&Cable) + Send + 'static,
) -> (computer::Run, Vec<Event>) {
    let run = {
        let cable = cable.clone();
        computer::run(plan, cable.clone(), move || play(&cable))
    };
    let events = cable.seen().split_off(run.begin.1);
    (run, events)
}

/// Runs a story in the usual order, then with one more thread switch than in a run before, at
/// a point where this switch was not tried yet in the same situation. `each` checks a run and
/// says whether it showed something new: then the runs that go on from it come first.
fn orders(
    runs: usize,
    run: impl Fn(&[Switch]) -> (computer::Run, Vec<Event>),
    mut each: impl FnMut(&str, &computer::Run, &[Event]) -> bool,
) {
    let mut tried = HashSet::new();
    let (mut plans, mut later) = (VecDeque::from([Vec::new()]), VecDeque::new());
    for number in 0..runs {
        let line = if plans.is_empty() || number % 4 == 3 && !later.is_empty() {
            &mut later
        } else {
            &mut plans
        };
        // One from anywhere in the line: the same ones each time.
        let place = number * 7_919 % line.len().max(1);
        let Some(plan) = line.swap_remove_front(place) else {
            return;
        };
        let (run, events) = run(&plan);
        let new = each(
            &format!("the order with the switches {plan:?}"),
            &run,
            &events,
        );
        let line = if new { &mut plans } else { &mut later };
        let after = plan.last().map_or(run.begin.0, |(at, _)| at + 1);
        for (at, choice) in run.choices.iter().enumerate().skip(after) {
            for &other in &choice.others {
                if tried.insert((choice.situation, other)) {
                    line.push_back([&plan[..], &[(at, other)]].concat());
                }
            }
        }
    }
}

/// The scope of the search that holds the story.
fn scope(story: Story) -> Scope {
    let losses = u8::from(story.loss != Loss::None);
    let changes = u8::from(story.change.is_some()) + u8::from(story.from_empty);
    let mut scope = Scope::new(story.presses, losses, changes);
    if story.from_empty {
        scope = scope.with(May::StartEmpty);
    }
    if story.loss == Loss::AtQuestion {
        scope = scope.with(May::MissQuestion);
    }
    if story.device_ends {
        scope = scope.with(May::DeviceEnds);
    }
    if story.change == Some(OTHER) {
        scope = scope.with(May::OtherKind);
    }
    scope
}

/// What the real code does is a way through the path that the search goes through, so what
/// the search says holds for the code. The rules are checked on the real runs too: "a loss"
/// covers @REPLUG-FRESH, and "a loss at a question" covers @REPLUG-ALWAYS.
#[test]
fn the_real_engine_does_what_the_path_says() {
    const NONE: Story = Story {
        presses: 1,
        change: None,
        loss: Loss::None,
        stops_early: false,
        ends_after: None,
        from_empty: false,
        device_ends: false,
    };
    let stories = [
        (
            "a loss",
            Story {
                presses: 2,
                loss: Loss::Later,
                ..NONE
            },
        ),
        (
            "a loss at a question",
            Story {
                loss: Loss::AtQuestion,
                from_empty: true,
                ..NONE
            },
        ),
        (
            "a change of route",
            Story {
                change: Some(PRO),
                ..NONE
            },
        ),
        (
            "a press in a change of route",
            Story {
                presses: 2,
                change: Some(PRO),
                ends_after: Some(2),
                ..NONE
            },
        ),
        (
            "a change of kind",
            Story {
                change: Some(OTHER),
                ..NONE
            },
        ),
        (
            "a first device, Blackout and its release",
            Story {
                presses: 2,
                from_empty: true,
                ..NONE
            },
        ),
        (
            "a stop in a change of route",
            Story {
                change: Some(PRO),
                stops_early: true,
                ..NONE
            },
        ),
        (
            "a stop in a change of kind",
            Story {
                change: Some(OTHER),
                stops_early: true,
                ..NONE
            },
        ),
        (
            "a device that ends, then a change of route",
            Story {
                presses: 2,
                change: Some(PRO),
                device_ends: true,
                ..NONE
            },
        ),
    ];
    for (name, story) in stories {
        let mut follower = Follower::new(scope(story));
        orders(
            RUNS,
            |plan| {
                let cable = if story.loss == Loss::AtQuestion {
                    Cable::lost_at_question()
                } else {
                    Cable::default()
                };
                go(plan, cable, move |cable| play(story, cable))
            },
            |order, run, events| {
                let reached = follower.reached();
                assert_eq!(
                    run.stuck, None,
                    "{name}, {order}: a thread waits without end after {events:?}"
                );
                if let Some(at) = follower.stray(events) {
                    panic!(
                        "{name}, {order}: the product does what the path in `path.rs` does not have. \
                         Compare the steps with the product. The last event: {:?}",
                        &events[..=at]
                    );
                }
                if let Some((rule, at)) = broken(events).first() {
                    panic!(
                        "{name}, {order}, breaks the rule \"{rule}\": {:?}",
                        &events[..=*at]
                    );
                }
                follower.reached() > reached
            },
        );
    }
}

/// Where something hangs for good.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Hang {
    /// The system does not come back from the opening of the device.
    Opening,
    /// The port thread does not come back from its look for a lost adapter.
    Look,
    /// An edit, a save or a UI keeps the front.
    Front,
}

#[test]
fn nothing_that_hangs_on_one_output_stops_the_frames_of_another() {
    for hang in [Hang::Opening, Hang::Look, Hang::Front] {
        orders(
            RUNS,
            |plan| {
                go(plan, Cable::default(), move |cable| {
                    beside_a_hang(hang, cable)
                })
            },
            |order, run, events| {
                assert_eq!(run.stuck, None, "{hang:?}, {order}: {events:?}");
                true
            },
        );
    }
}

fn beside_a_hang(hang: Hang, cable: &Cable) {
    let (holds, hangs) = (
        Arc::new(real::sync::atomic::AtomicBool::new(false)),
        Arc::new(real::sync::atomic::AtomicBool::new(false)),
    );
    let waits = {
        let (holds, hangs) = (Arc::clone(&holds), Arc::clone(&hangs));
        move || {
            let holds = Arc::clone(&holds);
            hangs.store(holds.load(Ordering::Acquire), Ordering::Release);
            computer::wait(move || !holds.load(Ordering::Acquire), None);
        }
    };
    let (engine, front) = start(cable, Does::default(), waits.clone());
    let open =
        |number, light, universe| set_output(&front, cable, number, light, universe).unwrap();
    open(2, OTHER, 1).join().unwrap();
    if hang == Hang::Look {
        open(1, PRO, 2).join().unwrap();
    }
    holds.store(true, Ordering::Release);
    match hang {
        Hang::Opening => drop(open(1, PRO, 2)),
        Hang::Look => cable.unplug(),
        Hang::Front => {
            let front = Arc::clone(&front);
            thread::start("a save that hangs", move || {
                let _front = front.lock().unwrap();
                waits();
            });
        }
    }
    computer::wait(move || hangs.load(Ordering::Acquire), None);
    // Output 2 goes on, or the run goes round without end.
    let begin = cable.seen().len();
    cable.until(move |seen| {
        let other = |event: &&Event| matches!(event, Event::Now(Seen::Took { light: OTHER, .. }));
        seen[begin..].iter().filter(other).nth(2).is_some()
    });
    holds.store(false, Ordering::Release);
    stop(&front, cable);
    drop(engine);
}

/// After its return a device takes no frame that it accepted before, and the newest one
/// arrives although the route ends at once (@SMALL-REST @REPLUG-FRESH). A `take` that read
/// nothing newer than the return accepts its frame for the port before, also when it ends
/// after the return.
#[test]
fn a_returned_device_begins_with_the_newest_frame() {
    type Opens = fn(Find) -> io::Result<DmxUsbPro>;
    let ways: [(&str, Opens); 2] = [
        ("on the clock", DmxUsbPro::open),
        ("in virtual time", DmxUsbPro::open_virtual),
    ];
    for (name, open) in ways {
        orders(
            RUNS,
            |plan| {
                go(plan, Cable::default(), move |cable| {
                    let mut device = open(finder(cable.clone(), || {})).unwrap();
                    let accepts = |device: &mut DmxUsbPro, level| {
                        while device.take(&[level; 2]) != Outcome::Accepted {
                            thread::yield_now();
                        }
                    };
                    accepts(&mut device, LIT);
                    cable.unplug();
                    cable.plug();
                    // The device does not know of the loss yet, or fails.
                    let outcome = device.take(&[0; 2]);
                    let found = Event::Now(Seen::Found);
                    let found = cable.seen().iter().position(|event| *event == found);
                    if outcome == Outcome::Accepted
                        && found.is_none_or(|found| computer::knew() > found)
                    {
                        cable.note(Event::Accepted(1));
                    }
                    cable.until(|seen| seen.contains(&Event::Now(Seen::Found)));
                    accepts(&mut device, LIT + 2);
                    device.finish_route();
                })
            },
            |order, run, events| {
                assert_eq!(run.stuck, None, "{name}, {order}: {events:?}");
                let since = events
                    .iter()
                    .skip_while(|event| **event != Event::Now(Seen::Found));
                let first = if since.clone().any(|event| *event == Event::Accepted(1)) {
                    1
                } else {
                    2
                };
                let taken: Vec<u8> = since
                    .filter_map(|event| {
                        if let Event::Now(Seen::Took { presses, .. }) = event {
                            Some(*presses)
                        } else {
                            None
                        }
                    })
                    .collect();
                assert!(
                    taken.iter().all(|frame| *frame >= first) && taken.last() == Some(&2),
                    "{name}, {order}: the light takes the frames {taken:?}"
                );
                true
            },
        );
    }
}

/// A device ended by a panic, and the output changes its universe. The recovery worker opens
/// one device for the new lane, and not a second one while the lane takes the first. A stop
/// makes the light dark, also when the worker has the device in hand (@SMALL-REST
/// @OUTPUT-MODEL). Each run tries one more order from the opening on.
#[test]
fn the_recovery_worker_opens_one_device_and_a_stop_makes_it_dark() {
    // The moment between 2 steps of the lane is short: it takes more runs to come there.
    for (stops, runs) in [(false, 10 * RUNS), (true, RUNS)] {
        let mut first = true;
        orders(
            runs,
            |plan| {
                let cable = Cable::default();
                let (run, _) = go(plan, cable.clone(), move |cable| reopens(stops, cable));
                assert_eq!(cable.opened(), 2, "the devices, stops: {stops}, {plan:?}");
                (run, cable.seen())
            },
            |order, run, events| {
                assert_eq!(run.stuck, None, "stops: {stops}, {order}: {events:?}");
                let last = events.iter().rev().find(took);
                let dark = Event::Now(Seen::Took {
                    light: PRO,
                    presses: Light::LAST,
                });
                assert_eq!(last, Some(&dark), "stops: {stops}, {order}: {events:?}");
                // One switch is enough: the runs with 2 of them come last.
                real::mem::take(&mut first)
            },
        );
    }
}

fn reopens(stops: bool, cable: &Cable) {
    let begun = Arc::new(real::sync::atomic::AtomicBool::new(false));
    let begins = {
        let cable = cable.clone();
        move || {
            if cable.seen().contains(&ENDED) && !begun.swap(true, Ordering::Relaxed) {
                computer::begin();
            }
        }
    };
    let does = Does {
        ends_after: None,
        panics: Some(|seen| seen.iter().any(|event| took(&event))),
    };
    let (engine, front) = start(cable, does, begins);
    let open = |universe| set_output(&front, cable, 1, PRO, universe).unwrap();
    open(1).join().unwrap();
    cable.until(|seen| seen.contains(&ENDED));
    open(2).join().unwrap();
    let port = cable.clone();
    computer::wait(move || port.answered(1), None);
    if !stops {
        // The light takes frames of the new device.
        cable.until(|seen| {
            let since = seen.iter().skip_while(|event| **event != ENDED);
            since.filter(took).nth(2).is_some()
        });
    }
    stop(&front, cable);
    drop(engine);
}

/// The part of `crates/engine/src/lib.rs` that `engine.rs` had to copy.
#[test]
fn the_copy_of_the_engine_root_is_the_product() {
    let end = |text: &'static str| {
        let (_, end) = text.split_once("impl Drop for Engine {").unwrap();
        end.split_once("\n}\n").unwrap().0
    };
    assert_eq!(
        end(include_str!("engine.rs")),
        end(include_str!("../../../engine/src/lib.rs"))
    );
}
