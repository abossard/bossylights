# Five places where two of our rules disagree

For the owner. Planner, 2026-12-01. Issue #406.

**Status:** waiting for your five answers. Nothing is built before.

```mermaid
flowchart LR
  D1["1 Two lights on<br/>one address"]
  D2["2 A cable falls out<br/>while LIVE is on"]
  D3["3 Tune a look<br/>while locked"]
  D4["4 Highest wins,<br/>on lights with no dimmer"]
  D5["5 What Undo<br/>takes back"]
  D2 --> B1["unblocks: lost output<br/>on the top bar, Add lights"]
  D3 --> B2["unblocks: Lock on<br/>controllers"]
  D1 --> B3["unblocks: Patch screen"]
  D5 --> B4["unblocks: In/Out screen"]
```

| # | In one line | I recommend |
|---|---|---|
| 1 | May two lights sit on the same address? | No. Two devices on one address are one light |
| 2 | Does LIVE block repairs? | No. Repair and "find this light" always work |
| 3 | Does Lock stop you from tuning a look? | No. Lock keeps every pad in place, the look can be tuned |
| 4 | What does "highest wins" do on a light without a dimmer? | Nothing, as today. Add a dimmer for the group if you want it |
| 5 | What does Undo take back? | Every change to the show, a finished recording pass too. Never a setting of this computer |

---

## 1. Two lights on one address

```mermaid
flowchart LR
  A["Rule A, your exception:<br/>allowed, shown as a clash"] --- X(("clash")) --- B["Rule B, decision 48:<br/>refused, one light per channel"]
```

**The scene.** You buy a second Cameo Thunderwash and set both to address 27, so they always do the same. In Patch you add the second one at 27.

| | Today |
|---|---|
| The engine | refuses it: "overlaps" |
| The catalog you approved | shows the shared cells in red and offers "move to a free address", as if it were allowed |

| Option | You do | You get | Cost |
|---|---|---|---|
| **A. One light (recommended)** | patch it once. Both devices listen to address 27 | they always do the same. Nothing can clash | the patch shows one light, not two |
| B. Allowed, shown red | patch both at 27 | two lights in the patch | two lights can now ask for different values on one channel. A new rule must pick the winner, in a second place. Our theory forbids that |
| C. A counted twin | patch one, set "2 devices" | as A, and the count is shown | one more field, only for looks |

With A the red clash cells and "move to a free address" leave the catalog. A drag onto a used address snaps back.

<details><summary>For agents: the lines</summary>

| Side | Where |
|---|---|
| A | `docs/agents/owner-rules.md:21`. `ui/src/controls/rows/patch.ts:138, 142, 168, 201` |
| B | `docs/design/who-wins.md:91-96` (decision 48, 2026-11-19). `docs/design/theory.md:429`. `crates/rig/src/patch.rs:17, 406, 828`. `patch.ts:281` |
| Build after the answer | A: catalog rows and `owner-rules.md:21`. B: `crates/rig/src/patch.rs` and a who-wins rule, which changes the real-time core |

</details>

---

## 2. A cable falls out while LIVE is on

```mermaid
flowchart LR
  L["LIVE is on:<br/>DJ link, recording,<br/>autopilot, lock"] --> K["The USB DMX cable<br/>is kicked out"]
  K --> Q{"May you set up<br/>the output again?"}
  Q -- "catalog today: no" --> O["LIVE off:<br/>the night's automation stops"]
  Q -- "recommended: yes" --> R["Pick the adapter,<br/>the show goes on"]
```

**The scene.** Saturday, LIVE is on. Someone kicks the USB DMX cable. The mover, the hazer, the UV wash, the Beam Ball and the strobe freeze. The four WLED rows play on. You plug it in again and it shows up as a new adapter. In/Out says: not while LIVE is on.

A second case of the same rule: you swap a broken light mid-show. "Add lights" says that it works mid-show and that the new light flashes. The engine design says that the flash ("find this light") is refused while LIVE is on.

| Option | While LIVE is on | Cost |
|---|---|---|
| **A. Repair always works (recommended)** | a lost output can get its device back. "Find this light" works. Changing an output that runs fine waits until LIVE is off | one rule more: "lost" is the exception |
| B. LIVE blocks all of it | a repair means LIVE off: DJ link, recording, autopilot and lock all stop | the night stops for a cable |
| C. LIVE blocks nothing here | every output can be changed mid-show | a slip in In/Out can cut a running output |

<details><summary>For agents: the lines</summary>

| Side | Where |
|---|---|
| Blocks | `ui/src/controls/rows/inout.ts:23, 31-33`. `docs/design/channel-model.md:397` (Identify refused `Live`) |
| Allows | `inout.ts:35` ("this is how a lost output gets another device"). `ui/src/controls/rows/patch.ts:286` ("works mid-show") |
| Note | the engine has no LIVE yet: this is decided before it is built. After the answer, slice c of #403 and the Add lights rows of #400 can be built |

</details>

---

## 3. Tune a look while locked

**The scene.** LIVE and Lock are on. "Sunset" on pad 3 is too bright on the UV wash. Between two songs you open Looks and want to pull its dimmer down.

| | Says |
|---|---|
| Your decision 21 | Lock holds everything that changes **what a press does**: the layout, which look a pad plays, pages, Learn, mappings. "Everything else works" |
| The effects design, citing your answer "lock-scope" | saving a look is refused while Lock is on |

Both are yours. They disagree on one point: is the content of a look part of "what a press does"?

| Option | Lock holds | To tune "Sunset" | Cost |
|---|---|---|---|
| **A. Places, not content (recommended)** | where every pad is and what it is mapped to | just do it. Pad 3 still plays "Sunset", now darker | a look can change under a locked pad. It takes several steps in Looks, never a slip on the Console |
| B. Places and content | also every saved look | unlock first. Then every pad can also be moved by a slip, in the dark | tuning opens the whole surface |
| C. Content only of looks that are not playing | | works unless "Sunset" runs right now | a rule that depends on the moment: hard to hold in your head |

<details><summary>For agents: the lines</summary>

| Side | Where |
|---|---|
| Decision 21 | `ui/src/controls/spec.ts:233-246`. `ui/src/controls/commands.ts:23` |
| Refused while locked | `docs/design/effects.md:296, 343` |
| Build after the answer | docs only. Also settles whether Lock reaches controllers (#404) |

</details>

---

## 4. "Highest wins", on lights with no dimmer

```mermaid
flowchart LR
  S["Two looks of the same rank<br/>set the whole rig"] --> M["Mover, UV wash, Beam Ball:<br/>have a dimmer channel<br/>the brighter look wins"]
  S --> W["WLED rows, the strobe's colour:<br/>no dimmer channel<br/>the later look wins"]
```

**The scene.** "Highest wins for brightness" is on. Two autopilot looks overlap. The mover takes the brighter one. The WLED rows take the later one. The rig shows two looks at once.

This is how you decided it (no dimmer is invented for a light: its brightness lives in its colour). It is here because the review counted it as a clash, and because the switch is built in a way that will not survive the next engine step.

| Option | On a light without a dimmer | Cost |
|---|---|---|
| **A. As decided (recommended)** | the later look wins. To get "highest", add a dimmer for the group in Patch, one step | the split in the scene above, until you add that dimmer |
| B. Highest on each colour channel | red from one look, blue from the other | a colour nobody chose. Our theory says no |
| C. No global switch | "highest" is set per light in Patch only | one more thing to set up per light |

<details><summary>For agents: the lines</summary>

| What | Where |
|---|---|
| The switch writes the flag on every dimmer at every patch change | `crates/engine/src/tick.rs:612-616, 690-693`. `crates/engine-core/src/channel.rs:335` |
| The design: a flag per channel, the switch is one bulk edit | `docs/design/channel-model.md:170-173`. `docs/design/who-wins.md:26, 103` |
| Build note, whatever the answer | when Patch can set the flag per channel (#251), the switch may write it once, when it is flipped, and never again on a patch change. That is the tick: the planner reads the plan |

</details>

---

## 5. What Undo takes back

Three small questions about one rule. The theory says: Undo is for the show you made. It is never for what happens now, and never for a setting of this computer.

| | The scene | Today's rule | Options |
|---|---|---|---|
| **a. The audio input** | At home you pick the laptop microphone. At the venue you pick the USB interface. Later you press Undo three times to take back a patch edit. One of the steps switches the input back to the microphone, or is refused because that input is gone, and Undo is stuck behind it | the input is kept with the app, not the show, yet changing it is an Undo step | **A (recommended): never in Undo.** It is a setting of this computer. B: stays in Undo |
| **b. One beat source, or a list** | VirtualDJ drives the beat and crashes. With a list (VirtualDJ, then sound, then tap) the beat falls to the sound by itself. With one pick it stops until you pick another | the design has an ordered list of 1 to 5. The catalog you approved has a single pick | **A (recommended): the list.** The In/Out control becomes an ordered list. B: a single pick, you switch by hand |
| **c. A recorded pass** | You record a pass over a song and do not like it. You press Undo. Nothing happens to the pass: only "Undo last pass" in Songs removes it | "Every action can be undone", but a pass has its own button | **A (recommended): a finished pass is one Undo step too.** It is saved with the show, so Undo takes it back. The button in Songs stays as a shortcut. B: two separate things, and the sentence in the product page changes to "every change to the show" |

<details><summary>For agents: the lines</summary>

| Part | Where |
|---|---|
| a | `docs/design/tempo-feeds.md:13, 137, 158` ("an Undo to an input that is gone is refused and stays in history"). `ui/src/controls/rows/inout.ts:240-250`. `docs/design/theory.md:244-248` |
| b | `tempo-feeds.md:136, 154`. `inout.ts:44-61` (`Picker.cards`, `SetTempoFeed`) |
| c | `PRODUCT.md:53`. `ui/src/controls/rows/songs.ts:142`. `ui/src/controls/findings.ts:43`. Map item #40, "Undo for everything" |
| Build after the answer | docs and catalog rows only |

</details>

---

## After your answers

| Decision | Then |
|---|---|
| 1 | one docs and catalog ticket. With B: an engine ticket first |
| 2 | #403 slice c and the Add lights rows of #400 may be built |
| 3 | one docs ticket. #404 knows what Lock means for a controller |
| 4 | a build note on #251 |
| 5 | one docs and catalog ticket |
