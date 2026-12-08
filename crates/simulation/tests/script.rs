//! A shared list of `contract/slice-sequences.json` is a script without times and faults.
//! Each list becomes a script and back, with no change. The script also goes to JSON text and back.

use serde_json::Value;
use simulation::Script;

#[test]
fn each_shared_list_becomes_a_script_and_back() {
    let text = include_str!("../../../contract/slice-sequences.json");
    let lists: Vec<Value> = serde_json::from_str(text).unwrap();
    assert!(!lists.is_empty());
    for list in lists {
        let case = list["case"].as_str().unwrap();
        let commands = list["commands"].as_array().unwrap();
        let script = Script::from_list(case, commands);
        let again: Script = serde_json::from_str(&serde_json::to_string(&script).unwrap()).unwrap();
        assert_eq!(again, script, "{case}");
        assert_eq!(script.list(), (case, commands.clone()), "{case}");
    }
}
