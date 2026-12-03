//! The text of the engine program of today for one patch: the sizes, `engine/1-time.vm`,
//! `engine/2-plays.vm`, the ports, the patch, `engine/3-engine.vm` and the result. The
//! desk makes this text from the show. `semantics.md`, part T.

/// How many of each thing the program has room for. Today: 32 plays, 992 grabs.
#[derive(Clone, Copy, Debug)]
pub struct Sizes {
    pub plays: usize,
    pub grabs: usize,
    pub connections: usize,
    pub ids: usize,
    pub outputs: usize,
}

/// `patch`: the parts of the patch after `(space n)`. `fields`: the field number of each
/// word of a look, in the order of the words.
pub fn text(
    name: &str,
    sizes: Sizes,
    space: u32,
    patch: &str,
    fields: &[u64],
    engine: &str,
) -> String {
    let read = |file: &str| std::fs::read_to_string(format!("{engine}/{file}")).unwrap();
    let Sizes {
        plays,
        grabs,
        connections,
        ids,
        outputs,
    } = sizes;
    let n = fields.len();
    let offers: String = fields
        .iter()
        .enumerate()
        .map(|(j, k)| {
            format!("(match (at w {j}) (none u (tag offer gap)) (some v (tag offer word (rec (field {k}) (value v)))))")
        })
        .collect();
    let sounds = |p: &str, e: &str| {
        format!(
            "(tag source sounds (rec (rank (get {p} rank)) (order (get {p} order)) (offers (call offers-of (call look-words (get {p} look) {e})))))"
        )
    };
    let mut sources = String::new();
    for i in 0..plays {
        sources += &format!(
            "(match (at (cell sources slots) {i}) (none u (tag source silent)) (some p (match (get p state) (waiting b (tag source silent)) (playing u {}) (kept m {}))))\n",
            sounds("p", "(call elapsed (cell clock c) (get p start))"),
            sounds("p", "m")
        );
    }
    for i in 0..grabs {
        sources += &format!(
            "(match (at (cell sources grabs) {i}) (none u (tag source silent)) (some g (tag source sounds (rec (rank 2) (order (get g order)) (offers (call offers-of (get g words)))))))\n"
        );
    }
    format!(
        "(program {name}
  (const plays {plays}) (const grabs {grabs}) (const fields {n}) (const connections {connections})
  (const ids {ids}) (const outputs {outputs}) (const channels {space}) (const channel-last (- channels 1)) (const connection-last (- connections 1))
  {time}
  {plays_text}
  (type id (rec (slot (int 0 play-last)) (generation (int 0 4294967295))))
  (port settle (rec)) (port output out-event) (port tap (rec)) (port release-tempo (rec)) (port feed (int 30 300)) (port feeds feeds)
  (port lock (rec (f (int 0 4)) (t lock))) (port beat (rec (f (int 0 4)) (t tempo)))
  (port start (rec (slot (int 0 play-last)) (generation (int 0 4294967295)) (rank (int 0 2)) (when (int 0 2)) (look look)))
  (port keep id) (port release id) (port release-all (rec)) (port rules (rec (stay bool)))
  (port grab (rec (entry (int 0 grab-last)) (change (variant (start words) (offers words) (keep) (free)))))
  (port set-channel (rec (channel (int 0 channel-last)) (byte (int 0 255))))
  (port release-channel (int 0 channel-last)) (port release-channels (rec))
  (port master (int 0 255)) (port blackout-latch bool)
  (port blackout (rec (connection (int 0 connection-last)) (on bool)))
  (patch (space {space}) {patch})
  (port identify (arr ids offer))
  {engine_text}
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order order) (offers (arr {n} offer))))))
  (fn offers-of ((w words)) (arr {n} offer) (arr {offers}))
  (result (rec
    (sources (arr {sources}))
    (raw (build i channels (match (at (cell raw held) i) (none u (tag raw free)) (some h (tag raw held (rec (channel i) (byte (get h byte))))))))
    (master (cell desk master))
    (blackout (or (cell desk latch) (for i connections (any bool false) (or any (match (at (cell desk holders) i) (off u false) (on d true) (lingers d true))))))
    (identify (cell desk identify)))))",
        time = read("1-time.vm"),
        plays_text = read("2-plays.vm"),
        engine_text = read("3-engine.vm"),
    )
}
