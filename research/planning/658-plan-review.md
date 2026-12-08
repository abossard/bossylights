| #658 plan review | Decision |
|---|---|
| Scope | **Gaps. No run authorized.** Investigate the missing replay frame, not the dark frame on CI. |
| Recommended run | Use one disposable archive of `a00c6bc586b7289211eb207434ea9f8757a7c21b`, tree `14e043b2e9eb026ca7d1fb8cc00f1045bfe31fe6`. No new merge candidate. |
| Prior evidence | The timeouts occurred at `57ba3796` and `d949601b`, not at the archive base. The saved logs match their recorded hashes. Neither run recorded raw reads. |
| Custody | Lead confirmed custody of the held `wip/655` ref and private reports (hand-over 7406265696, mail 1162). Keep both unchanged. Keep the new plan, patch, hashes, command and result separately under #658. |

| Gap | Required evidence |
|---|---|
| Locate the frame | Count absolute byte offsets, including discarded bytes and label 3. Ordinal 1 ends at the parser cursor, not the end of its read. Preserve the remainder of that read. |
| Explain a missing capture | Record bounded parser decisions: waiting for bytes, discarded prefix or invalid frame, and successful capture, with their offsets. Compare raw framing independently. Include valid non-green bytes and truncated evidence. A read error or empty record does not prove a failed write. |
| Stop condition | Both reviewers check the same plan revision. Run the fragment table, then one agreed scenario on the disposable copy. No recurrence is inconclusive. No extra reader, wake, sleep, retry, product hook or hardware. |
