| Current decision after the checker’s answer | #634 remains held. No PR or merge approval. |
|---|---|
| Release app | The checker confirmed that the current brief requires the actual **release** window to connect without taking focus (mail 1763). A debug window is supplemental only. Do not run it as a substitute or launch the release app on the owner’s desktop. |
| Environment | Artifacts updated the existing `other-machine` question in place (1767–1769). A named isolated machine, user or VM with separate data and display permits inspection only, not execution. No venue or run is approved. |
| Queue | [#147](https://github.com/abossard/bossylights/issues/147) records SCOPED PASS on `bea22c59` / `c5359657`. No other branch gets this slot. The hold does not prevent a separately proven and authorized #662 prerequisite from proceeding when eligible. #661 remains blocked with auto-merge off. |

## Assessment before the checker’s answer

| Snapshot fix at `bea22c59`, tree `c5359657` | Recommendation |
|---|---|
| **Keep SCOPED PASS.** The independent checker did not observe the native window in the snapshot run. | A hidden **debug** native window can provide same-commit connection evidence. It cannot prove a **release** native connection. No contained, authorized release-window session is identified. |

| Source | What it requires or proves |
|---|---|
| `plans/634.md:7,78–80,89–90` | Use the real app and engine from the exact build, a temporary show and the shipped fixture library. Observe the connected page, the running output, and the marked Query, subscription and DDP bytes together. The plan does not specify a release profile or native screenshots. “Check release and Blackout” refers to releasing a held channel (A3), not a compiler profile. |
| `crew/reports/634-inputs/README.md:5–10,38–39` | For the old `5e5adc70` check, the instructions explicitly required a **native release** window. They allowed browser screenshots, not a browser substitute for that window. The old report records a native connection and browser images. Its evidence does not transfer. |
| `crew/reports/634-ux-review-2-bea22c59.md` | Thirteen 512-byte comparisons passed. Both widths showed Blackout on and off. Wrong bytes and stale markers failed. The three narrow allocation checks passed. These are independent results for this tree, not native results. |
| Exact verify, `test-e2e.log:38,43–44` | The debug native page showed the engine on its test port. The separate hidden/focus test passed; the visible-person test was skipped. These tests did **not** use the independent checker's marked show and DDP receiver. Do not combine the sessions into one witness. The log path is in `/tmp/bossy-634-integrated.GPgtR6/verify.log`. |
| `scripts/check-release-shell.mjs:8–31`, `.github/workflows/ci.yml:43–47` | CI builds binaries and reads their contents for prohibited hooks. The separate shell tests build the debug shell (`e2e/shell.spec.ts:174–177`). Neither opens the release window against the independent snapshot fixture. |

**A possible native addendum, not run authority.** The documented procedure starts the debug shell hidden, without focus, on a private engine address and with a temporary show-data folder (`e2e/shell.spec.ts:110–129,640–659`). The test window does not activate the app or take focus on reopen (`shell/src/main.rs:94–125,135–149,205–217,230–254`). The test reads text from the actual webview, including `connected` and its own engine address (`e2e/shell.spec.ts:488–532,542–559`). The shell's adoption message alone precedes window creation and cannot prove a live subscription.

Before any run, lead and checker must agree whether this profile satisfies the **current** check. If so, name the exact archive, binary profiles and hashes, real built UI, private folder, loopback endpoints and allowed inputs. Require the independent checker to observe the native page's running output **in the same marked fixture session** as Query, Changed and the DDP receiver. Use the actual Blackout control. Do not invent a fixture display or a raw channel table. Keep browser images labeled as browser images. A generic e2e pass or a previous capture is not a substitute. The result would be a *debug native connection*, not release packaging or a release-native launch.

**If the release check still applies, hold.** In release, `start()` selects a person's window and `data()` uses the real app folder (`shell/src/main.rs:247–254,340–365`). The shell evaluates the data path before it decides to adopt an engine (`:103–108`). A free port does not isolate those effects. The debug override selects the show's folder. It does not isolate everything that the webview stores. This note grants no release launch, new runner, CI dispatch, approval or merge. A separately authorized isolated GUI session would need its own data and display.
