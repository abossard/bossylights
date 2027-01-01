//! A script that is wrong gives a fault, and a script that passes a limit does not hang.
#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test reads the scripts of the fork, starts the oracle and measures time; the crate does not"
)]
mod support;

use std::time::Instant;

use fx_script::{Fault, Limits, Script};
use matrix_preview::{Cell, Channels, MatrixPreview};
use support::{SEED, input};

/// Small limits, so a script that passes them stops soon.
const LIMITS: Limits = Limits {
    memory_bytes: 16 << 20,
    stack_bytes: 256 << 10,
    work: 200,
};

/// A script that follows the contract and draws each cell in red, with `body` after its
/// methods. A body can replace a method.
fn script(body: &str) -> String {
    format!(
        r#"var testAlgo;
(function () {{
    var algo = {{ apiVersion: 3, name: "Test", usesAudio: false, acceptColors: 1, properties: [] }};
    algo.rgbMapStepCount = function () {{ return 1; }};
    algo.rgbMapSetColors = function () {{}};
    algo.rgbMap = function (width, height) {{
        var map = new Float32Array(width * height * 3);
        for (var at = 0; at < map.length; at += 3) {{ map[at + 1] = 1; map[at + 2] = 1; }}
        return map;
    }};
    {body}
    testAlgo = algo;
    return algo;
}})();"#
    )
}

fn load(body: &str) -> Result<Script, Fault> {
    Script::load("", &script(body), SEED, LIMITS)
}

/// The result of one render into a preview of 4 by 2, and the preview after it.
fn render(script: &mut Script) -> (Result<(), Fault>, MatrixPreview) {
    let mut preview = MatrixPreview::new(4, 2, Channels::Rgb);
    preview.cells_mut().fill(Cell::rgb(1, 2, 3));
    (script.render(&input(0).frame(), &mut preview), preview)
}

const RED: Cell = Cell::rgb(255, 0, 0);
const AS_IT_WAS: Cell = Cell::rgb(1, 2, 3);

#[test]
fn a_script_that_passes_a_limit_in_each_render_gives_the_limit_fault_each_time() {
    let cases = [
        (
            "an endless loop",
            "algo.rgbMap = function () { while (true) {} };",
        ),
        (
            "an endless loop that catches each error",
            "algo.rgbMap = function () { while (true) { try { while (true) {} } catch (error) {} } };",
        ),
        (
            "arrays without end",
            "var kept = []; algo.rgbMap = function () { while (true) kept.push(new Float64Array(65536)); };",
        ),
        (
            "small objects without end",
            "var kept = []; algo.rgbMap = function () { while (true) kept.push({ at: kept.length }); };",
        ),
        (
            "a text that doubles without end",
            "var text = 'x'; algo.rgbMap = function () { while (true) text += text; };",
        ),
        (
            "calls without end",
            "function deep() { return deep() + 1; } algo.rgbMap = function () { return deep(); };",
        ),
    ];
    for (name, body) in cases {
        let mut script = load(body).unwrap_or_else(|fault| panic!("{name}: {fault:?}"));
        let start = Instant::now();
        for turn in ["first", "second"] {
            let (result, preview) = render(&mut script);
            assert_eq!(result, Err(Fault::Limit), "{name}, {turn} render");
            assert!(
                preview.cells().iter().all(|cell| *cell == AS_IT_WAS),
                "{name}: a fault changes no cell"
            );
        }
        println!(
            "{name}: 2 renders gave Fault::Limit in {:?}",
            start.elapsed()
        );
    }
}

#[test]
fn the_limit_stops_a_script_at_the_same_loop_turn_in_2_runs() {
    let body = "var turns = 0; algo.properties = ['name:turns|type:string|display:Turns|write:setTurns|read:getTurns'];
        algo.setTurns = function () {}; algo.getTurns = function () { return turns; };
        algo.rgbMap = function () { while (true) turns++; };";
    let turns = || {
        let mut script = load(body).expect("the script loads");
        assert_eq!(render(&mut script).0, Err(Fault::Limit));
        script.set("turns", "").expect("the script tells its turns");
        script.properties()[0].value.clone()
    };
    let (first, second) = (turns(), turns());
    println!(
        "loop turns before Fault::Limit with a limit of {} units of work: {first}, and {second} in a second run",
        LIMITS.work
    );
    assert_eq!(first, second);
}

/// The limit of work is a count of units, and the engine counts 1 unit for each 10,000
/// loop turns. Thus the time to the limit grows with the work that the engine does
/// in one loop turn. This test shows the times: they are a risk, not a rule.
#[test]
fn the_time_to_the_limit_grows_with_the_work_of_one_loop_turn() {
    let small = Limits { work: 2, ..LIMITS };
    let empty = "algo.rgbMap = function () { while (true) {} };";
    let cases = [
        ("an empty loop", small, empty),
        (
            "a loop that reverses 16,384 numbers",
            small,
            "var big = new Float64Array(16384); algo.rgbMap = function () { while (true) big.reverse(); };",
        ),
        (
            "a loop that reverses 131,072 numbers",
            small,
            "var big = new Float64Array(131072); algo.rgbMap = function () { while (true) big.reverse(); };",
        ),
        (
            "an empty loop with the default limits",
            Limits::default(),
            empty,
        ),
    ];
    for (name, limits, body) in cases {
        let mut script = Script::load("", &script(body), SEED, limits)
            .unwrap_or_else(|fault| panic!("{name}: {fault:?}"));
        let start = Instant::now();
        assert_eq!(render(&mut script).0, Err(Fault::Limit), "{name}");
        println!(
            "{name}: Fault::Limit after {:?} with a limit of {} units of work",
            start.elapsed(),
            limits.work
        );
    }
}

#[test]
fn after_a_limit_the_next_render_works() {
    let cases = [
        (
            "a loop in the first render only",
            "var draw = algo.rgbMap, first = true; algo.rgbMap = function (w, h) { if (first) { first = false; while (true) {} } return draw(w, h); };",
        ),
        (
            "arrays in the first render only",
            "var draw = algo.rgbMap, first = true; algo.rgbMap = function (w, h) { var kept = []; if (first) { first = false; while (true) kept.push(new Float64Array(65536)); } return draw(w, h); };",
        ),
        (
            "small objects in the first render only",
            "var draw = algo.rgbMap, first = true; algo.rgbMap = function (w, h) { var kept = []; if (first) { first = false; while (true) kept.push({ at: kept }); } return draw(w, h); };",
        ),
        (
            "calls in the first render only",
            "var draw = algo.rgbMap, first = true; function deep() { return deep() + 1; } algo.rgbMap = function (w, h) { if (first) { first = false; deep(); } return draw(w, h); };",
        ),
    ];
    for (name, body) in cases {
        let mut script = load(body).unwrap_or_else(|fault| panic!("{name}: {fault:?}"));
        assert_eq!(
            render(&mut script).0,
            Err(Fault::Limit),
            "{name}, first render"
        );
        let (result, preview) = render(&mut script);
        assert_eq!(result, Ok(()), "{name}, second render");
        assert!(
            preview.cells().iter().all(|cell| *cell == RED),
            "{name}: the second render draws each cell"
        );
        println!("{name}: Fault::Limit, then a render that works");
    }
}

#[test]
fn a_limit_stops_each_call_of_a_script() {
    assert_eq!(
        load("while (true) {}").err(),
        Some(Fault::Limit),
        "a loop at load"
    );
    assert_eq!(
        load("var kept = []; while (true) kept.push(new Float64Array(65536));").err(),
        Some(Fault::Limit),
        "memory at load"
    );

    let property = "algo.properties = ['name:speed|type:range|display:Speed|values:1,9|write:setSpeed|read:getSpeed'];";
    let endless = format!("{property} algo.getSpeed = function () {{ while (true) {{}} }};");
    assert_eq!(
        load(&endless).err(),
        Some(Fault::Limit),
        "a loop in the method that reads a property"
    );
    let endless = format!(
        "{property} algo.getSpeed = function () {{ return 5; }}; algo.setSpeed = function () {{ while (true) {{}} }};"
    );
    let mut script = load(&endless).expect("the script loads");
    assert_eq!(
        script.set("speed", "3"),
        Err(Fault::Limit),
        "a loop in the method that writes a property"
    );
    assert_eq!(render(&mut script).0, Ok(()), "a render after the limit");

    // One count of work for each public call: the getters after a load or a `set` share its
    // limit of 200 units: about 900,000 turns of this loop. 2 parts of 650,000 turns pass it,
    // 2 parts of 300,000 do not.
    let turns = |count: u32| format!("for (var turn = 0; turn < {count}; turn++) {{}}");
    let read = |count: u32| {
        format!(
            "{property} algo.setSpeed = function () {{ {} }}; algo.getSpeed = function () {{ {} return 5; }};",
            turns(count),
            turns(count)
        )
    };
    let loaded = |count: u32| load(&format!("{} {}", turns(count), read(count)));
    assert_eq!(
        loaded(650_000).err(),
        Some(Fault::Limit),
        "a load and its getter"
    );
    assert_eq!(loaded(300_000).err(), None, "a small load and its getter");
    let mut script = load(&read(650_000)).expect("the script loads");
    assert_eq!(
        script.set("speed", "3"),
        Err(Fault::Limit),
        "a set and its getter"
    );

    let mut script =
        load("algo.rgbMapStepCount = function () { while (true) {} };").expect("the script loads");
    assert_eq!(
        render(&mut script).0,
        Err(Fault::Limit),
        "a loop in the step count"
    );

    let mut script = load(
        "var drawn = algo.rgbMap; algo.rgbMap = function (width, height) { var map = drawn(width, height); Object.defineProperty(map, 'length', { get: function () { while (true) {} } }); return map; };",
    )
    .expect("the script loads");
    assert_eq!(
        render(&mut script).0,
        Err(Fault::Limit),
        "a loop in the length of the result"
    );
}

#[test]
fn a_script_that_is_wrong_gives_its_fault() {
    let syntax = |fault: &Fault| matches!(fault, Fault::Syntax(text) if text.contains("SyntaxError") && (text.contains("script:1") || text.contains("library:1")));
    let contract = |fault: &Fault| matches!(fault, Fault::Contract(_));
    let thrown = |fault: &Fault| matches!(fault, Fault::Thrown(text) if text.contains("Error: no light") && text.contains("script:"));

    // At load. Each case is the full text of a script.
    type Check = fn(&Fault) -> bool;
    let whole: [(&str, String, Check); 12] = [
        (
            "a text that is not JavaScript",
            "var algo = ;".to_owned(),
            syntax,
        ),
        (
            "a library text that is not JavaScript",
            String::new(),
            syntax,
        ),
        ("a script that gives no object", "42;".to_owned(), contract),
        ("no rgbMap", script("delete algo.rgbMap;"), contract),
        (
            "no rgbMapStepCount",
            script("algo.rgbMapStepCount = 1;"),
            contract,
        ),
        (
            "no rgbMapSetColors",
            script("delete algo.rgbMapSetColors;"),
            contract,
        ),
        ("no apiVersion", script("delete algo.apiVersion;"), contract),
        (
            "properties that are not an array",
            script("algo.properties = 'name:speed';"),
            contract,
        ),
        (
            "an error at load",
            script("throw new Error('no light');"),
            thrown,
        ),
        (
            "a property text of more than 64 KiB",
            script("algo.properties = ['name:a|type:string|display:' + 'x'.repeat(70000)];"),
            contract,
        ),
        (
            "more than 256 property texts",
            script("algo.properties = new Array(257).fill('name:a|type:string');"),
            contract,
        ),
        (
            "a property value of more than 64 KiB",
            script(
                "algo.properties = ['name:a|type:string|display:A|write:setA|read:getA']; algo.setA = function () {}; algo.getA = function () { return 'x'.repeat(70000); };",
            ),
            contract,
        ),
    ];
    for (name, source, expected) in whole {
        let library = if name.starts_with("a library") {
            "function ("
        } else {
            "var HSVUtil = {};"
        };
        let fault = Script::load(library, &source, SEED, LIMITS)
            .err()
            .unwrap_or_else(|| panic!("{name}: the script loads"));
        assert!(expected(&fault), "{name}: {fault:?}");
        println!("{name}: {fault:?}");
    }

    // At render. Each case is the body of a script that loads.
    let text: Check = |fault| *fault == Fault::Thrown("no light".to_owned());
    // A thrown `null` is a value of the script, not a limit.
    let null: Check = |fault| *fault == Fault::Thrown("null".to_owned());
    // The host runs no job of a `Promise`, and the jobs fill the memory. A `WeakRef` and a
    // `FinalizationRegistry` follow the garbage collector. So these are not globals, and a
    // job that a script leaves is a fault.
    let missing: Check =
        |fault| matches!(fault, Fault::Thrown(text) if text.contains("is not defined"));
    let job = |fault: &Fault| matches!(fault, Fault::Contract(text) if text.contains("await"));
    let bodies: [(&str, &str, Check); 14] = [
        (
            "a Promise",
            "algo.rgbMap = function () { new Promise(function () {}); };",
            missing,
        ),
        (
            "a WeakRef",
            "algo.rgbMap = function () { new WeakRef({}); };",
            missing,
        ),
        (
            "a FinalizationRegistry",
            "algo.rgbMap = function () { new FinalizationRegistry(function () {}); };",
            missing,
        ),
        (
            "a job in the queue",
            "algo.rgbMap = function () { queueMicrotask(function () {}); };",
            missing,
        ),
        (
            "an async function that waits",
            "var draw = algo.rgbMap; algo.rgbMap = function (w, h) { (async function () { await 0; })(); return draw(w, h); };",
            job,
        ),
        (
            "a Promise of an async function",
            "var draw = algo.rgbMap; algo.rgbMap = function (w, h) { (async function () {})().constructor.resolve().then(function () {}); return draw(w, h); };",
            job,
        ),
        (
            "an error in rgbMap",
            "algo.rgbMap = function () { throw new Error('no light'); };",
            thrown,
        ),
        (
            "a text that rgbMap throws",
            "algo.rgbMap = function () { throw 'no light'; };",
            text,
        ),
        (
            "null that rgbMap throws",
            "algo.rgbMap = function () { throw null; };",
            null,
        ),
        (
            "rgbMap gives an array",
            "algo.rgbMap = function (w, h) { return new Array(w * h * 3).fill(0); };",
            contract,
        ),
        (
            "rgbMap gives 64-bit numbers",
            "algo.rgbMap = function (w, h) { return new Float64Array(w * h * 3); };",
            contract,
        ),
        (
            "rgbMap gives too few values",
            "algo.rgbMap = function (w, h) { return new Float32Array(w * h * 3 - 3); };",
            contract,
        ),
        (
            "rgbMap gives a part of a larger buffer",
            "algo.rgbMap = function (w, h) { return new Float32Array(w * h * 6).subarray(0, w * h * 3); };",
            contract,
        ),
        (
            "rgbMap gives nothing",
            "algo.rgbMap = function () {};",
            contract,
        ),
    ];
    for (name, body, expected) in bodies {
        let mut script = load(body).unwrap_or_else(|fault| panic!("{name}: {fault:?}"));
        let (result, preview) = render(&mut script);
        let fault = result
            .err()
            .unwrap_or_else(|| panic!("{name}: the render works"));
        assert!(expected(&fault), "{name}: {fault:?}");
        assert!(
            preview.cells().iter().all(|cell| *cell == AS_IT_WAS),
            "{name}: a fault changes no cell"
        );
        println!("{name}: {fault:?}");
    }

    let mut script = load("").expect("the script loads");
    assert!(
        matches!(script.set("speed", "3"), Err(Fault::Contract(_))),
        "a property that the script does not have"
    );
    let (result, preview) = render(&mut script);
    assert_eq!(result, Ok(()));
    assert!(preview.cells().iter().all(|cell| *cell == RED));
}
