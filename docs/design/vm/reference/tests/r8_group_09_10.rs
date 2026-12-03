//! Directed checks for the report times in round 8 findings 09 and 10.

use vm_reference::scenario;

fn tap(stay: u64, checks: &str) -> Result<Vec<String>, String> {
    scenario::run(&format!(
        "(engine today
           (sizes (plays 1) (grabs 1) (grab 1) (connections 1) (ids 1) (outputs 1))
           (tree (nodes 1) (items 1) (words 1) (targets 1) (size 1))
           (space 1) (channel 0 0 0))
         (start today)
         (wake 90ms (queue reports (attached 90ms 0 {stay}ms 1)))
         (wake 100ms (queue 3
           (item 100ms set-channel (rec (channel 0) (byte 200)))
           (item 100ms release-channel 0)))
         (frame (0 200 raw))
         {checks}"
    ))
}

#[test]
fn r8_09_the_same_write_can_clear_different_frames() {
    // At 44 Hz the next four due frames are these times, rounded up to ns.
    // In both rows the device deadline is 101 ms + 0 ms.
    for (published, last_lit, first_dark) in [(102, 0, 122_727_273), (180, 3, 190_909_091)] {
        let mut checks = format!(
            "(wake 122727273 (queue reports (reported 101ms {published}ms
                (outcome 101ms 0 1 2 100ms 101ms accepted 101ms (offered)))))"
        );
        let dues = [122_727_273, 145_454_546, 168_181_819, 190_909_091];
        for (index, due) in dues.into_iter().enumerate() {
            if index > 0 {
                checks.push_str(&format!("(wake {due})"));
            }
            let (byte, tag) = if index < last_lit {
                (200, "raw")
            } else {
                (0, "rest")
            };
            checks.push_str(&format!("(frame (0 {byte} {tag}))"));
            if due == first_dark {
                let producer_wait = published - 101;
                let queue_wait = due - published * 1_000_000;
                checks.push_str(&format!("(output-delays (101ms 101ms {published}ms {due} {producer_wait}ms {queue_wait}))"));
            } else {
                checks.push_str("(output-delays)");
            }
        }
        tap(0, &checks).unwrap();
    }
}

#[test]
fn r8_10_acceptance_waits_for_usb_completion_and_uses_its_stay_deadline() {
    tap(
        50,
        "(wake 105ms (queue reports (outcome 101ms 0 1 2 100ms 101ms accepted 120ms (offered))))
         (frame (0 200 raw))
         (trace (frame))
         (wake 119ms)
         (trace (frame))
         (wake 120ms)
         (trace (4294967295 2 output) (frame))
         (output-delays (101ms 120ms NotKnown 120ms NotKnown NotKnown))
         (frame (0 200 raw))
         (wake 169ms)
         (frame (0 200 raw))
         (wake 170ms)
         (frame (0 0 rest))",
    )
    .unwrap();
}

#[test]
fn r8_10_failure_waits_for_completion_and_publication() {
    tap(
        50,
        "(wake 105ms (queue reports (reported 120ms 125ms
             (outcome 101ms 0 1 2 100ms 101ms failed (offered)))))
         (frame (0 200 raw))
         (count excused 0 0)
         (wake 120ms)
         (frame (0 200 raw))
         (wake 130ms)
         (frame (0 0 rest))
         (count excused 0 1)
         (output-delays (101ms 120ms 125ms 130ms 5ms 5ms))",
    )
    .unwrap();
}
