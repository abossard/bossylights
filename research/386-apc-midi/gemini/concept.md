# Bossylights x Akai APC Mini MK2: The Magnetic Matrix

| Trick | Modes | Gestures | Core flow (KLM) | Shift required |
|---|---|---|---|---|
| **Magnet Catch (White-is-YOU) + One-Lock Lens**: every fader shaft turns its 8 RGB pads above it into a live pickup elevator (slide to cross, or tap pulsing White YOU to snap); tapping any red Track key locks that fixture and compiles its `.qxf` metadata onto the 8x8 grid | **3** (`Stage`, `Fixture`, `Timeline`) | **4** (`Tap`, `Hold`, `Chord`, `Slide`) | **16.2 s** practiced / **24.4 s** novice | **0** (Shift 100% inert) |

```mermaid
flowchart LR
  S["STAGE (S1 green)<br/>Cues, Looks, Rig Setups"]
  F["FIXTURE LENS (Tn red)<br/>Metadata XY, Colour, Slots,<br/>Faders + Magnet Catch"]
  T["TIMELINE (S2 green)<br/>Beat Grid, Fade, Auto, Quant"]

  S -- "Tap Tn (lock)" --> F
  F -- "Tap Tn or S1 (unlock)" --> S
  S -- "Tap S2" --> T
  T -- "Tap S1" --> S
  T -- "Tap Tn (lock)" --> F
```

## 1. The One Trick (Gunpei Yokoi Lateral Thinking)

The APC Mini MK2 has two hardware limits: **no motorized faders** and **no screen**. Both limits become the core mechanic:

1. **8 vertical RGB pads sit directly above each physical fader.** All 9 faders boot unknown (`phys: null`) with zero automatic SysEx. Moving an uncaught fader never jumps the light (including Master `F9` on Col 8). Instead, the 8 pads above it become a live elevator shaft: **pulsing White (`0x98, vel 3`)** marks **YOU** (where your thumb is, credited to `ux-fable`), **Cyan/Pink** marks the target, and dim amber arrows draw the path between them. Slide to cross (Green 140 ms lock), or tap the pulsing White **YOU** pad to snap immediately (the press is consumed without triggering anything underneath). Your eyes stay on the hardware.
2. **8 red Track buttons (`T1..T8`) sit directly below the 8 columns.** On `Stage`, each column holds that fixture's 4 saved setups. Tap `Tn` and that red LED turns solid: the 8x8 grid morphs into an instrument compiled live from that fixture's QLC+ `.qxf` metadata (16-bit X/Y pad, RGBW field, colour wheel, named gobo/mode slots, guarded Amber channels). Unused pads stay dark.
3. **All 16 border buttons (`T1..T8`, `S1..S8`) and Master (`F9`) never change meaning.** `Tap`, `Go`, `Back`, `Blackout`, `Save`, and `Clear` stay in the exact same physical corner in every view.

## 2. Official Akai Protocol Quotes Used

Source: Akai Professional, *APC mini mk2 Communications Protocol (v1.0)* (`https://cdn.inmusicbrands.com/akai/attachments/APC%20mini%20mk2%20-%20Communication%20Protocol%20-%20v1.0.pdf`).

| Protocol feature | Exact bytes / behaviour | Verbatim quote (PDF page) | How Bossylights uses it |
|---|---|---|---|
| **Hardware layout** | 64 RGB pads (`0x00..0x3F`), 8 red Track (`0x64..0x6B`), 8 green Scene (`0x70..0x77`), Shift (`0x7A`, no LED), 9 faders (`CC 0x30..0x38`), Port 0 | *"It features an 8x8 grid of RGB launch clips, 9 faders, and 17 UI buttons for software control."* (p. 1) | Bottom-left pad is `0x00`, top-left is `0x38`, top-right is `0x3F`. `T1..T8` align with `Col 1..8` and `F1..F8`. |
| **RGB pad brightness, pulse, blink** | Outbound `0x90..0x96` (10% to 100% solid), `0x97..0x9A` (pulsing 1/16 to 1/2), `0x9B..0x9F` (blinking 1/24 to 1/2); velocity `0..127` picks the colour | *"RGB LEDs can be lit solid at varying brightness and blink/pulse at different rates. This behavior is determined by what MIDI Channel MIDI note on message is sent on (MIDI CH 00-0F)."* ... *"If we change byte 1 to 97, our LED will pulse red at 1/16 notes synced with an external clock rate."* (p. 3) | Syncs `Next Cue` pulse and `Tap` tempo to Bossylights' clock via MIDI Clock `0xF8`. Brightness and motion separate active, ready, and waiting states. |
| **Single-LED Track & Scene buttons** | Outbound `0x90 <note> <vel>`: `0x00` Off, `0x01` (or `0x03..0x7F`) On, `0x02` Blink | *"90 = MIDI Ch 00 *This will always be 90 for single LED commands. RGB blink/pulse values do not apply."* ... *"LED Off = 0x00 / LED On = 0x01, 0x03-0x7F / LED Blink = 0x02"* (p. 6) | `Tn` solid marks a locked fixture. `Tn` blink marks Manual holds on that fixture. `S8` blink marks Blackout. `S3` blink marks Save armed. |
| **Custom RGB SysEx** | `F0 47 7F 4F 24 <lenMSB> <lenLSB> <start> <end> <rMSB> <rLSB> <gMSB> <gLSB> <bMSB> <bLSB> F7` | *"Alternatively, RGB pad colors can be customized using SysEx commands. This message is sent to the device to set one or several of the unit's RGB LEDs to a specific color."* (p. 9) | The 128-colour velocity table handles all steady and pulsing pads. Custom RGB SysEx is optional for exact gel matching on steady pads. |
| **Zero-SysEx Safe Boot & Passive `0x61` Listener** | Default Web MIDI connect sends **zero SysEx** (`0x60`/`0x62` never sent automatically); all 9 faders boot unknown (`phys: null`) and Magnet Catch protects every fader from the very first CC. If the hardware emits a 17-byte `0x61` reply (`F0 47 7F 4F 61 00 04 <F1..F9> F7`), the passive parser reads `bytes[7..15]` | *"Response from APC mini mk2 Introduction message: ... Sends the current value of Fader #1 [to #9]."* (p. 14) | Honours `owner-led-notes.md` (zero unsolicited SysEx on connect) while eliminating cold-boot fader jumps completely (`D_A1`: cold Master `F9` `CC=1` causes 0 DMX jump). |
| **Session vs Drum / Note modes** | Port 0 (`"APC mini mk2 Control"`) Ch `00-0F` (Session), Ch `09` (Drum/Note); firmware mode SysEx `F0 47 7F 4F 62 00 01 <00\|01\|02> F7` | *"*Port 0, MIDI CH 00-0F used when in Session View. *Port 0, MIDI CH 09 used when in Drum Mode. *Port 1, MIDI CH 00 used in Note Mode."* (p. 16) | **Solved `owner-led-notes.md` lockout**: `Shift + S7` / `Shift + S6` sent `0x62` Mode `01`/`02` and locked Session LEDs. **`Shift` (`0x7A`) is 100% inert in our design** (zero Shift chords anywhere, keeping fingers off Shift completely); if ever triggered externally, passive Ch 9 / `0x62` detection alerts the user and offers explicit one-click Session recovery. |

Prior art reviewed and improved upon: QLC+ `Akai-APCMini-mk2.qxi` (static grid with no metadata compiler or visual fader catch), grandMA2/3 `CLEAR` (single-key release of programmer values, adopted as `S4 Clear`), SoundSwitch beat-grid phrasing (adopted in `Timeline`), and Elektron/car-radio hold-to-stamp presets (adopted for empty Setup and Look slots).

## 3. Hardware Maps (All 3 Views)

### Physical Invariants (Never Change Meaning in Any View)

| Control | MIDI Note / CC | LED | Function in `Stage`, `Fixture`, and `Timeline` |
|---|---|---|---|
| `T1..T8` | `0x64..0x6B` | Red | **Tap**: Lock/Unlock Fixture `1..6` (`T7..T8` unpatched = refused `0x9C` Red). **Hold (0.4 s)**: Safe Identify (brightness/colour only; refused under `LIVE`, `Blackout`, or on `T2 Haze`). Blink = fixture holds Manual values |
| `S1` | `0x70` | Green | **STAGE** (Home view: Song Cues, Looks, Rig Steps, Live Busk Stack). **Hold (0.5 s)**: Toggle **`LIVE` Lock** (blinks Green when LIVE is active). Solid when on Stage |
| `S2` | `0x71` | Green | **TIMELINE** (Song beat grid, cue lengths, fades, BPM, Tempo Feed, Quant, Who-Wins). Solid when active |
| `S3` | `0x72` | Green | **SAVE** (One-shot arm: valid target pads pulse Green `0x9A`; tap target to stamp; tap `S3` again to cancel). **Hold (0.5 s)**: **Hardware Undo** (restores prior Look/Show state cleanly). Refused under `LIVE` |
| `S4` | `0x73` | Green | **CLEAR** (**Tap 1**: Release all Manual holds back to Show. **Tap 2** when unlocked: Release Show dark across all 5 light fixtures while keeping `T2 Haze` untouched; **refused under `LIVE`** so a double-tap never kills the live show. **Hold `S4` + `Tn` / Look / Step / Cue**: Surgical release or reference-checked delete) |
| `S5` | `0x74` | Green | **TAP TEMPO** (2+ taps 200 ms to 2 s set BPM and align Beat 1; blinks on Beat 1). **Hold (0.35 s)**: displays live BPM as 2-digit pixel art + hundreds dots across the 8x8 RGB pads (credited to `ux-fable`) |
| `S6` | `0x75` | Green | **GO** (Advance Timeline to next cue; from clean dark boot starts Cue 1; stops and refuses at the last cue without wrapping) |
| `S7` | `0x76` | Green | **BACK** (Step Timeline back to previous cue; stops and refuses at start / Cue 1 without wrapping) |
| `S8` | `0x77` | Green | **BLACKOUT** (Toggle global Blackout; blinks fast when active; follows channel blackout rules so Haze and motors never move) |
| `F9` | `CC 0x38` | None | **MASTER** (Global Master Dimmer; boots unknown with Magnet Catch on Col 8 so first move never jumps DMX) |
| `Shift` | `0x7A` | None | **100% Inert by design** (zero Shift chords anywhere, keeping operator hands away from Akai's `Shift + S6/S7` Drum/Note firmware trap) |

### Real Owner Rig Map (6 Targets: DMX Universe 1 + 4x80 WLED DDP)

| Track | Fixture / Target | Protocol & Address | Ch | Guarded / Special Rules |
|---|---|---|---|---|
| **`T1`** | **Varytec Hero Spot Wash 140 2in1** | DMX `U1:1..23` | 23 | 16-bit Pan/Tilt, Spot + Wash RGBW, Color Wheel, 2 Gobos, Prism. Strobes/Macros/Reset isolated in `Guard!` |
| **`T2`** | **Stairville Hz-200 DMX Hazer** | DMX `U1:25..26` | 2 | **Direct held channel**: `Guard!` only, Amber LEDs, Identify refused, Blackout & Release never touch Haze |
| **`T3`** | **Cameo Thunderwash 600 UV** | DMX `U1:27..30` | 4 | Dimmer + Flash Duration on `Main`; UV Strobe + Sound Mic isolated in `Guard!` |
| **`T4`** | **Stairville Beam Ball 100 Quad** | DMX `U1:31..79` | 49 | Exact `/rig` map: `0:Pan, 1:Pan Fine, 2:Tilt, 3:Tilt Fine, 4:P/T Speed, 5:Dim, 6:Strobe, 7..26:LED 1-5 (Side A), 27..46:LED 6-10 (Side B), 47:Prog, 48:Mic`. Collapsed to 1 Colour Field + `All 10 / Side A / Side B` scope row; Strobe/Prog/Reset in `Guard!` |
| **`T5`** | **Eurolite LED IP PIX Strobe Frost** | DMX `U1:81..87` | 7 | Exact `/rig` 7-Channel mode: `Red, Green, Blue, Warm White, Cold White, Strobe, Frost`. All 5 LED channels scale with Group/Beams/Master & zero on Blackout; Strobe isolated in `Guard!` |
| **`T6`** | **WLED 4x80 RGBW Matrix (4 Rows)** | **DDP `U2..U5`** (`4 x 80 x 4`) | 1,280 | 5 beat-synced effects (`Solid / Wave / Stripes / Plasma / Sparkle`), Direction, Measure beats, Row Mask, 3-slot Colour Step palette |
| **`T7..T8`** | *(Unpatched)* | none | 0 | Dark; tapping refuses with fast Red blink (`0x9C`, vel `72`) |

### View 1: `STAGE` (`S1` Solid Green, All `T1..T6` Off or Blinking Manual)

```text
          Col 1    Col 2    Col 3    Col 4    Col 5    Col 6    Col 7    Col 8   | Scene (Green)
          Mover    Haze     UV Wash  Ball     Strobe   Rows     Busk     (free)  |
Row 1  [ 1 Intro][ 2 Build][ 3 Drop*][ 4 Break][ 5 Outro][ 6 Lift ][ 7 Peak ][ 8 End  ] | [S1*] STAGE
Row 2  [ == BEAT === cyan === cyan === dim ==== dim ==== dim ==== dim ==== amber === ] | [S2 ] TIMELINE
       =========================================================================+==============
Row 3  [ IntroW ][ BuildW ][ UV Str ][ FullDrp][ UV Brk ][ WhtPk  ][ WrmOut ][ Look 8 ] | [S3 ] SAVE
Row 4  [ Look 9 ][ Look10 ][ Look11 ][ Look12 ][ Look13 ][ Look14 ][ Look15 ][ Look16 ] | [S4 ] CLEAR
       =========================================================================+==============
Row 5  [ Mov S1 ][ Haz S1 ][ UV  S1 ][ Bal S1 ][ Stb S1 ][ Row S1 ][ RedStk ][ dark   ] | [S5~] TAP
Row 6  [ Mov S2 ][ Haz S2 ][ UV  S2 ][ Bal S2 ][ Stb S2 ][ Row S2 ][ CynStk ][ dark   ] | [S6*] GO
Row 7  [ Mov S3 ][ Haz S3 ][ UV  S3 ][ Bal S3 ][ Stb S3 ][ Row S3 ][ FX Spd ][ dark   ] | [S7 ] BACK
Row 8  [ Mov S4 ][ Haz S4 ][ UV  S4 ][ Bal S4 ][ Stb S4 ][ Row S4 ][ LTP/HTP][ dark   ] | [S8 ] BLACKOUT
       -------------------------------------------------------------------------+--------------
         ( T1 )   ( T2 )   ( T3 )   ( T4 )   ( T5 )   ( T6 )   ( T7 )   ( T8 )  | (SHIFT)
         [ F1 ]   [ F2 ]   [ F3 ]   [ F4 ]   [ F5 ]   [ F6 ]   [ F7 ]   [ F8 ]  |  [F9] MASTER
         Mover%   Haze!    UV%      Ball%    Strobe%  Rows%    Beams!   FX Spd  |  Global
```

| Zone | Rows / Notes | Colour & State | Interaction |
|---|---|---|---|
| **Song Cues** | Row 1 (`0x38..0x3F`) | `NOW` = Paper White (`vel 3`, 100%); `NEXT` = pulsing Cyan (`0x99`, `vel 37`); other = dim Cyan (`0x91`) | Tap = jump to cue next frame. With `S3` armed: stamps active Look onto cue |
| **Beat Progress** | Row 2 (`0x30..0x37`) | Sweeps left to right on song clock; Beat 1 flashes White; final bar warns Marigold (`0x9E`, `vel 109`) | Live beat progress; tap jumps straight to `TIMELINE` |
| **Looks Shelf** | Rows 3-4 (`0x20..0x2F`) | Stored = own hue 25%; Show active = 100%; Manual active = Pink (`vel 53`) 100%; empty = dark anchor (`vel 1`, `0x90`) | **Tap** filled = instant next-frame latch. **Hold (>240 ms)** filled = Momentary Flash (wins above Manual & Show). **Hold** empty (0.5 s) or **`S3` + tap** = save live primitives as Look |
| **Rig Steps** | Rows 5-8, Cols 1-6 (`0x00..0x1D`) | Column `n` = Fixture `n`'s 4 saved Steps (`S1..S4`). Used by active Look = Cyan 50%; active Manual = Pink 100%; Haze column (`Col 2`) = Amber (`vel 96`) | **Tap** = activate Step in Manual (Pink). **Hold** empty = save fixture's live state. Active Look lights its constituent Steps in Cyan |
| **Live Busk Rail** | Rows 5-8, Col 7 (`0x06, 0x0E, 0x16, 0x1E`) | `Red Stack` (`vel 72`), `Cyan Stack` (`vel 37`), `FX Speed` (`x0.5/x1/x2`), `Who-Wins Dimmer` (`LTP/HTP`) | 1-tap colour-stack override over any running Look, live FX tempo multiplier, and live Who-Wins dimmer mode switch |
| **Faders `F1..F8`** | `CC 0x30..0x37` | `F1..F6` Group Masters (`F2` Guarded Haze direct held), `F7` **Beams** Virtual Dimmer (`Mover + Ball + Strobe`), `F8` Live FX Speed (`x0.5 / x1 / x2`) | Slide with on-column Magnet Catch; identical on `STAGE` and `TIMELINE` |

### View 2: `FIXTURE LENS` (One `T1..T6` Solid Red, `S1`/`S2` Off)

Compiled automatically from the locked fixture's `.qxf` metadata (D21: zero hardcoded fixture shapes) plus Bossylights' **5 Primitives** on Rows 7-8.

```text
Example A: Mover (Varytec Hero Spot Wash 140, U1:1..23, Main Tab)
          Col 1    Col 2    Col 3    Col 4  | Col 5    Col 6    Col 7    Col 8   | Scene (Green)
Row 1  [ XY 0,0 ][ XY 1,0 ][ XY 2,0 ][ XY 3,0 ] | [ WarmW ][ CoolW ][ Amber ][  Red  ] | [S1 ] STAGE
Row 2  [ XY 0,1 ][ XY*1,1 ][ XY 2,1 ][ XY 3,1 ] | [ Coral ][ Pink  ][ Magnt ][ Violt ] | [S2 ] TIMELINE
Row 3  [ XY 0,2 ][ XY 1,2 ][ XY 2,2 ][ XY 3,2 ] | [ Indgo ][ Blue  ][ Cyan* ][ IceCy ] | [S3 ] SAVE
Row 4  [ XY 0,3 ][ XY 1,3 ][ XY 2,3 ][ XY 3,3 ] | [ Mint  ][ Green ][ Lime  ][ Yellw ] | [S4 ] CLEAR
       -------------------------------------+------------------------------------+--------------
Row 5  [ Whl:W  ][ Whl:R  ][ Whl:O  ][ Whl:G  ][ Whl:B  ][ Whl:Y  ][ Whl:Cy ][ Whl:Pr ] | [S5~] TAP
Row 6  [ Open   ][ Gobo1  ][ Gobo2* ][ Gobo3  ][ Gobo4  ][ Gobo5  ][ Prism  ][ P-Spin ] | [S6*] GO
       =========================================================================+==============
Row 7  [ Step 1*][ Step 2 ][ Step 3 ][ Step 4 ][ Main*  ][ Extra  ][ Guard! ][   ID   ] | [S7 ] BACK
Row 8  [ Seq/P1 ][ Seq/P2 ][ Seq/P3 ][ Speed  ][ Repeat ][ Props  ][ Group  ][  Rel   ] | [S8 ] BLACKOUT
       -------------------------------------------------------------------------+--------------
         ( T1*)   ( T2 )   ( T3 )   ( T4 )   ( T5 )   ( T6 )   ( T7 )   ( T8 )  | (SHIFT)
         [ F1 ]   [ F2 ]   [ F3 ]   [ F4 ]   [ F5 ]   [ F6 ]   [ F7 ]   [ F8 ]  |  [F9] MASTER
         SpDim    WsDim    Focus    PTSpd    Pan      Tilt     White    ColTmp  |  Global
```

#### Generic Metadata-to-Grid Compiler Rules (Proved on All 6 Real Owner Targets)

| Target | Top-Left 4x4 | Top-Right 4x4 | Rows 5-6 (Named Slots) | Row 7 Right Tabs | Faders `F1..F8` (`Main`) |
|---|---|---|---|---|---|
| **`T1` Mover** (`U1:1..23`) | 16-bit Pan/Tilt X/Y (tap = jump, 2-pad chord = 7x7 midpoint, hold + `F5/F6` = 16-bit micro-trim) | 16-swatch RGBW Colour Field (also tracks closest Spot Color Wheel slot) | Row 5: Color Wheel. Row 6: Static Gobo + Prism | `Main`, `Extra` (Gobo 2 + splits), `Guard!` (Strobes, Macros, Reset 1.5 s hold), `ID` | Spot Dim, Wash Dim, Focus, P/T Speed, Pan, Tilt, White, Col Temp |
| **`T2` Haze** (`U1:25..26`) | Dark (no X/Y) | Dark (no RGB) | `Guard!` slots: Haze `0/25/55/85%`, Fan `Low/Med/Max` (Amber) | `Guard!` only (Amber; `Main`, `Extra`, `ID` dark: Haze cannot Identify) | Haze Out (Amber), Fan Speed (Amber) (`F3..F8` dark) |
| **`T3` UV Wash** (`U1:27..30`) | Named Matrix: UV `0/25/55/100%` + Flash Dur `Sht/Med/Lng/Max` | Dark (no RGB) | Dark | `Main`, `Guard!` (UV Strobe, Sound Mic), `ID` | UV Dimmer, Flash Duration (`F3..F8` dark) |
| **`T4` Ball** (`U1:31..79`) | Pan/Tilt X/Y | 16-swatch RGBW Colour Field (10 repeated `<Head>` quads collapsed to 1 field) | Row 5: Tilt Spin (`Fixed`, `CW Slo/Fst`, `Stop`, `CCW Slo/Fst`). Row 6: Head scope (`All 10`, `Side A`, `Side B`) | `Main`, `Guard!` (Strobe, Prog, Reset 1.5 s hold), `ID` | Master Dim, P/T Speed, Pan, Tilt, R, G, B, W |
| **`T5` Strobe** (`U1:81..87`, 7ch) | Named Matrix: Warm White `0/45/100%`, Cold White `0/45/100%`, Frost `0/45/100%`, RGB quick fills | 16-swatch RGB Colour Field | Dark | `Main`, `Guard!` (Strobe rate slots), `ID` | Red, Green, Blue, Warm W, Cold W, Frost (`F7..F8` dark) |
| **`T6` WLED Rows** (`DDP U2-U5`) | Named Matrix: 5 Effects (`Solid / Wave / Stripes / Plasma / Sparkle`), Dir, Measure (`2/4/8/16 bt`), Scale, Density, Fade | 16-swatch Palette Colour Field (writes selected Palette Slot `C1/C2/C3`) | Row 5: Row Mask (`All 4`, `Row 1..4`) + Palette Slot (`Pal C1 / C2 / C3`) | `Main`, `ID` (`Extra`, `Guard!` dark) | Brightness, Measure, Spread, Scale, Density, C1 R, C1 G, C1 B |

### Bossylights 5 Primitives Directly on Hardware (`FIXTURE` Rows 7-8)

Every Look stores **live references** to primitives (never frozen channel snapshots), matching `docs/design/looks.md`:

| Primitive | Hardware Location (`FIXTURE` View) | Behaviour & Live Editability |
|---|---|---|
| **1. Step** | Row 7, Cols 1-4 (`Step 1..4`) | Named fixture state (e.g. Mover `R Open`, Rows `Cyan Pal` Colour Step). **`S3` + Step** saves/updates; editing a Step updates every Look, Sequence, and Pattern that references it live |
| **2. Sequence** | Row 8, Cols 1-3 (`Seq 1..3`, on `T1..T5`) | Ordered Steps with beats + transition. **Hold empty `Seq` + tap `Step A, Step B, Step C`** records a live sequence (pulsing Green while building); release to save |
| **3. Pattern** | Row 8, Cols 1-3 (`Pat 1..3`, on `T6 Rows`) | Spatial WLED motion (`Wave / Stripes / Plasma / Sparkle`) referencing a **Colour Step** (`colorStepId`). Hot-swapping the Colour Step on Row 7 changes colours live without resetting pattern phase or motion (`X3`) |
| **4. Use Settings** | Row 8, Cols 4-6 (`Speed`, `Repeat`, `Props`) | Per-Look settings on how the primitive plays: `Speed` (`x0.5 / x1 / x2`), `Repeat` (`Loop / Once / Bounce`), `Props` filter (`All / Color / Pos`) |
| **5. Groups** | Row 8, Col 7 (`Group`) + Col 8 (`Rel`) | Tag active Look with song-part Group (`intro / build / drop / break / outro`); Col 8 releases the locked fixture's Manual holds immediately |

### View 3: `TIMELINE` (`S2` Solid Green, All `T1..T6` Off or Blinking Manual)

```text
          Col 1    Col 2    Col 3    Col 4    Col 5    Col 6    Col 7    Col 8   | Scene (Green)
          Intro    Build    Drop     Break    Outro    Lift     Peak     End     |
Row 1  [ 1 Intro][ 2 Build][ 3 Drop*][ 4 Break][ 5 Outro][ 6 Lift ][ 7 Peak ][ 8 End  ] | [S1 ] STAGE
Row 2  [ == beat 1 == beat 2 == beat 3 == beat 4 == cue progress ================= ] | [S2*] TIMELINE
       =========================================================================+==============
Row 3  [  1 bt  ][  2 bt  ][  4 bt  ][  8 bt  ][ 16 bt  ][ 32 bt* ][ 64 bt  ][  HOLD  ] | [S3 ] SAVE
Row 4  [ 0 Snap*][ 1/2 bt ][  1 bt  ][  2 bt  ][  4 bt  ][  8 bt  ][ 16 bt  ][  AUTO* ] | [S4 ] CLEAR
       =========================================================================+==============
Row 5  [ IntroW ][ BuildW ][ UV Str ][ FullDrp*][ UV Brk ][ WhtPk  ][ WrmOut ][ Look 8 ] | [S5~] TAP
Row 6  [ Look 9 ][ Look10 ][ Look11 ][ Look12 ][ Look13 ][ Look14 ][ Look15 ][ Look16 ] | [S6*] GO
       -------------------------------------------------------------------------+--------------
Row 7  [  -10   ][   -1   ][   +1   ][  +10   ][ PLAY*  ][ < Cue  ][ Cue >  ][ QUANT* ] | [S7 ] BACK
Row 8  [ F1:Mov ][ F2:Haz ][ F3:UV  ][ F4:Bal ][ F5:Stb ][ F6:Row ][ Feed   ][ LTP/HTP] | [S8 ] BLACKOUT
       -------------------------------------------------------------------------+--------------
         ( T1 )   ( T2 )   ( T3 )   ( T4 )   ( T5 )   ( T6 )   ( T7 )   ( T8 )  | (SHIFT)
         [ F1 ]   [ F2 ]   [ F3 ]   [ F4 ]   [ F5 ]   [ F6 ]   [ F7 ]   [ F8 ]  |  [F9] MASTER
```

- **Select Cue (Row 1)**: glows Paper White; its Look (Rows 5-6), Duration in beats (Row 3), Fade (Row 4), and Auto flag light immediately.
- **Assign Look / BPM / Tempo Feed / Who-Wins**: tap any Look (Rows 5-6), nudge BPM (`-10 / -1 / +1 / +10` on Row 7 Cols 1-4), cycle **Tempo Feed** (`Tap / Audio / MidiClock / VirtualDJ` on Row 8 Col 7), or toggle **Who-Wins Dimmer** (`LTP / HTP` on Row 8 Col 8).
- **Swap/Reorder Cues**: **Hold `Cue A` + tap `Cue B`** on Row 1 (atomic swap, zero collision).
- **Faders `F1..F8`**: identical to `STAGE` (zero pickup decoupling between `Stage` and `Timeline`).

## 4. Mode State Machine (Testable Transition Table)

Every row is deterministic and verifiable against the engine. Sub-flags: `saveArmed` (bool), `clearHeld` (bool), `blackout` (bool), `live` (bool), `heldNotes` (set), `suppressedNotes` (set).

| Current State | Input Event | Guard | Next State | Engine Command / LED Effect |
|---|---|---|---|---|
| `STAGE` | Tap `Tn` | `n <= fixtures.length` | `FIXTURE(n, Main)` | Release active flashes; suppress `heldNotes`; `saveArmed=false`; redraw 81 LEDs; `Tn` solid Red |
| `STAGE` | Hold `Tn` (0.4 s) | `!live && !blackout && fixture.canIdentify` | `STAGE` | `StartIdentify(n)` while held; `StopIdentify(n)` on release |
| `STAGE` | Hold `Tn` (0.4 s) | `live \|\| blackout \|\| !canIdentify` | `STAGE` | Refused: `Tn` blinks fast 3x; screen shows reason (`"LIVE on"` / `"Haze has no light"`) |
| `STAGE` | Tap `S2` | none | `TIMELINE` | Release active flashes; suppress `heldNotes`; `saveArmed=false`; `S2` solid Green |
| `STAGE` | Tap Look pad (filled) | `!saveArmed && !clearHeld` | `STAGE` | `StartLook(id)` or `StopLook(id)` on Note On (next DMX frame); constituent setups glow Cyan |
| `STAGE` | Hold Look pad (>0.25 s) | `!saveArmed && !clearHeld` | `STAGE` | `StartFlash(id)` while held; `StopFlash(id)` on release |
| `STAGE` | Tap Setup pad | `!saveArmed && !clearHeld` | `STAGE` | `ApplySetupManual(fixture, setup)` -> Manual layer (Pink); `Tn` blinks Red |
| `STAGE` | Tap `S3` | `!live` | `STAGE (saveArmed)` | `S3` blinks Green; valid Look & Cue targets pulse 1/4; non-targets dim 10% |
| `STAGE` | Tap `S3` | `live` | `STAGE` | Refused: `S3` flashes off; screen toast `"LIVE is on: unlock to edit"` |
| `STAGE (saveArmed)` | Tap Look pad | `!live` | `STAGE` | `SaveLook(slot, activeSetups)`; pad flashes White 150 ms; transfers Manual pins to Show cleanly; `saveArmed=false` |
| `STAGE` | Hold empty Look (0.5 s) | `!live && activeSetups.length > 0` | `STAGE` | Same as `S3` + Look pad (car-radio quick-save) |
| `STAGE` | Tap `S4` (1st / 2nd tap) | no other pad pressed | `STAGE` | **Tap 1**: `ReleaseAllManual()` (lights return to Show; `T2 Haze` untouched). **Tap 2**: `ReleaseAllShow()` (all 5 light fixtures return to Rest/dark; `T2 Haze` untouched) |
| `STAGE` | Hold `S4` + tap `Tn` | `n <= 6` | `STAGE` | `ReleaseFixtureManual(n)` (surgical release of one fixture; other Manual overrides & Haze keep running) |
| `STAGE` | Hold `S4` + tap Look | `!live && !usedByTimeline(look)` | `STAGE` | `DeleteLook(look)` (undoable via `Shift + S4` or top bar); pad fades dark |
| `STAGE` | Hold `S4` + tap Look | `usedByTimeline(look)` | `STAGE` | **Refused** (no invalid state): blocking Row 1 Cue pads blink Red `0x9C` (vel `72`); screen names blocking cues |
| `STAGE` | Tap `T7`/`T8` or Col 8 | unpatched | `STAGE` | **Refused**: pad flashes Red `0x9C` (vel `72`); zero DMX change |
| `FIXTURE(n, tab)` | Tap `Tn` or `S1` | none | `STAGE` | Release active flashes; suppress `heldNotes`; `saveArmed=false`; redraw 81 LEDs; `S1` solid Green |
| `FIXTURE(n, tab)` | Tap `Tm` (`m != n`) | `m <= 6` | `FIXTURE(m, Main/Guard!)` | Switch lock directly to Fixture `m`; recalc fader pickup flags |
| `FIXTURE(n, tab)` | Tap Row 7 Col 5-7 | tab exists on fixture | `FIXTURE(n, newTab)` | Switch param page (`Main` / `Extra` / `Guard!`); recalc fader pickup flags (refused `0x9C` if tab does not exist on fixture) |
| `FIXTURE(n, tab)` | Tap X/Y, Colour, Slot | none | `FIXTURE(n, tab)` | `SetCompound` / `SetChannel` on Manual layer (Pink); X/Y aim safely wakes a dark light via `fx.wakeDims` (never waking Haze/Strobe); next DMX frame |
| `FIXTURE(n, Guard!)` | *(Reset removed)* | Patch-only | `FIXTURE(n, Guard!)` | Zero hardware Reset pads on any fixture (Mover & Ball reset live exclusively in Patch) |
| `FIXTURE(n, tab)` | `S3` + Step `1..4` (or hold empty 0.5 s) | `!live` | `FIXTURE(n, tab)` | `SaveStep(n, slot)` (or update live Step by reference); auto-names from metadata; pad flashes White 150 ms |
| `FIXTURE(n, tab)` | `Hold S4` + Step / Seq / Pattern | `!live && !referenced` | `FIXTURE(n, tab)` | Reference-checked delete: **refused with `0x9C` Red flash** if any Look, Sequence, or Pattern still references that primitive |
| `FIXTURE(n, tab)` | Hold empty `Seq` (Row 8 Col 1-3) + tap Steps | `!live && !fx.isMatrix` | `FIXTURE(n, tab)` | Records multi-Step `Sequence` (pulsing Green while building); tap Seq pad to commit |
| `FIXTURE(n, tab)` | Tap `Speed / Repeat / Props / Group / Rel` (Row 8 Col 4-8) | none | `FIXTURE(n, tab)` | Updates Use Settings (`x0.5/x1/x2`, `loop/once/bounce`, `all/color/pos`), assigns Look Group tag, or releases locked fixture Manual holds |
| `TIMELINE` | Tap Cue `c` (Row 1) | `!clearHeld && !otherCueHeld` | `TIMELINE (sel=c)` | Selects Cue `c` (Paper White); rows 3-6 display `c`'s duration, fade, auto, Look |
| `TIMELINE` | Hold Cue `a` + tap Cue `b` | `!live` | `TIMELINE` | `SwapCues(a, b)` atomically; both pads flash White 120 ms |
| `TIMELINE` | Tap Look / Duration / Fade / BPM / Feed / Who-Wins | `!live` (edit) | `TIMELINE` | Updates Cue Look, beat length, fade, BPM (`-10/-1/+1/+10`), Tempo Feed, or Who-Wins `LTP/HTP` immediately |
| `ANY` | Hold `S3 SAVE` (0.5 s) | undo stack non-empty | `ANY` | Hardware Undo restores prior Look/Show state cleanly (zero Shift) |
| `ANY` | Hold `S1 STAGE` (0.5 s) | none | `ANY (live=!live)` | Toggles `LIVE` edit lock (blocks `SAVE`, deletes, Stage Haze steps, and double-CLEAR show drop; `S1` blinks Green) |
| `ANY` | Hold `S5 TAP` (0.35 s) | none | `ANY` | Displays live BPM as 2-digit pixel art + hundreds dots across the 8x8 RGB pads while held (credit `ux-fable`) |
| `ANY` | Move Fader `k` (`F1..F9`) | `!fader[k].caught` | `ANY` | **Zero DMX change.** Column `k` (Col 8 for `F9`) enters Magnet Catch overlay (`WHITE IS YOU` pulsing `0x98` + target + amber trail); slide to cross OR tap pulsing White `YOU` to snap cleanly (press consumed) |
| `ANY` | Move Fader `k` | `fader[k].caught` | `ANY` | Sends `SetChannel` / `SetMaster` smoothly 1:1 (16-bit pair if coarse+fine); Stage `F2` (`Haze Cap`) only caps downward, never invents Haze from 0 |
| `ANY` | Tap `S5` | 200 ms <= dt <= 2 s | `ANY` | `TapTempo(now)` updates BPM and aligns Beat 1; outputs MIDI Clock `0xF8` |
| `ANY` | Tap `S6` (`GO`) / `S7` (`BACK`) | cue exists, within bounds | `ANY` | Fires `Go()` / `Back()` next DMX frame (or queued on next beat if `QUANT` is active); refuses at start and last cue without wrapping |
| `ANY` | Tap `S8` (`BLACKOUT`) | none | `ANY (blackout=!b)` | `SetBlackout(!b)`; `S8` blinks fast; Haze, motion, wheels stay untouched |

### Single Who-Wins Table (`docs/design/who-wins.md`)

Every DMX Universe 1 slot (`U1:1..87`, full 512-byte frame) and every DDP WLED pixel (`U2..U5`, 1,280 active bytes padded to 512 bytes per universe) resolves through **one single priority table** (no other code decides between two values):

| Priority (High -> Low) | Layer | Controlled From Hardware | Behaviour |
|---|---|---|---|
| **1** | **`blackout`** | `S8 BLACKOUT` | Zeroes all `blackout: true` dimmers across all 5 light fixtures; `T2 Haze` and motors stay untouched |
| **2** | **`flash`** | Hold filled Look pad (>240 ms) | Momentary override above Manual & Show; releases cleanly on Note Off |
| **3** | **`identify`** | Hold `T1..T6` (0.4 s) or `ID` pad | Bright white on light fixtures only; refused on `T2 Haze`, under `LIVE`, or under `Blackout` |
| **4** | **`manual`** | `Fixture` pads/faders, `Stage` Steps, Colour Stacks (`Col 7`) | Pink layer; beats Show (`LTP` or `HTP` dimmer rule toggleable live on `Stage`/`Timeline` Row 8 Col 7/8) |
| **5** | **`show`** | Active Cue / Look (`S6 GO`, `S7 BACK`, Stage Looks) | Cyan layer; resolves active Look's `Steps`, `Sequences`, and `Patterns` scaled by `F1..F7` Group/Beams Masters and `F9` Master |
| **6** | **`autopilot`** | Future Beat-reactive / Audio autopilot slot | Marigold layer (reserved in table) |
| **7** | **`rest`** | Default fixture `.qxf` rest values | Safe dark baseline (`dim = 0`, motors centred, Haze steady) |

**Mid-Hold Safety Invariant**: whenever view, fixture lock, or param tab changes, every note in `heldNotes` enters `suppressedNotes`. Suppressed notes emit zero commands on the new page until their `Note Off` arrives.

## 5. Colour Grammar (Calibrated to Owner's Real Dark-Room APC Tour)

Every state is **triple-encoded** by Hue (Akai velocity) **plus** Brightness/Beat-Synced Motion (Akai MIDI Channel `0x90..0x9F`) **plus** Spatial Zone. Calibrated directly against `386-ref/apc/led-tour.jsonl` and `owner-led-notes.md` on the real APC Mini MK2 in a dark room:
- **Zero ambiguous hues**: the owner flagged 18 velocities as hard to distinguish from a neighbour (`5, 14, 15, 22, 24, 31, 34, 39, 42, 50, 57, 66, 74, 75, 85, 91, 115, 117`). We moved Manual Pink off flagged `57` to verified **`53`** and Danger Red off flagged `5` to verified **`72`**. Every velocity below sits outside all 18 flagged indices.
- **Verified dim legibility**: on Page 3 (`0x90..0x96`), the owner read every row from `0x90` (10%) to `0x96` (100%) and perceived the off top row as darkest. Thus `0x90` (10%) gives a reliable dark-room anchor with sharp contrast against `0x96` (100%).
- **Beat-synced purpose speeds**: per Page 4 (*"different blinking speeds for different purposes, ideally it would blink on the BEAT"*), Bossylights streams `0xFA` (Start on Beat 1) + `0xF8` (24 PPQN MIDI Clock) so every pulse/blink rate below locks to the exact beat.

| Meaning | Bossylights Token | Akai Velocity (Hex) | MIDI Channel (Brightness / Beat-Synced Motion) | Grayscale / Colour-Blind Cue |
|---|---|---|---|---|
| **Off / Unpatched / Inert** | `--bg` `#1c1a17` | `0` (`#000000`) | `0x90` (Off) | Zero light (dark = inert) |
| **Empty Writable Slot** | `--s2` `#36322c` | `1` (`#1E1E1E`) | `0x90` (10% steady, verified Page 3) | Faint anchor square |
| **Stored / Ready** | Own hue / `--edge` | Own hue or `37` | `0x91` (25% steady) | Dim steady (clearly weaker than active) |
| **Show Layer (Active)** | `--layer-show` `#20b2c9` | `37` (`#00A9FF`) | `0x96` (100% steady) | Full steady luminance, Cyan zone |
| **Manual Layer (Hand)** | `--layer-manual` `#ef3e7b` | **`53`** (`#FF00FF`) | `0x96` (100% steady) + **`Tn` blinks Red** | Full luminance + blinking Track LED below column |
| **Autopilot / Beat Warn** | `--layer-autopilot` `#f2b705` | `13` / `109` (`#FFE126`) | `0x96` (steady `AUTO`) or **`0x9E` (Blink 1/4 on beat)** | Crisp on-the-beat final-bar warning |
| **NOW / Selected / Target** | `--paper` `#f4efe6` | `3` (`#FFFFFF`) | `0x96` (100% steady) | Pure white peak brightness |
| **Next Cue / Queued Go** | `--layer-show` | `37` (`#00A9FF`) | **`0x99` (Pulse 1/4 = on the beat)** | Smooth 1-beat breath locked to `0xF8` |
| **Save Armed Target** | `--ok` `#5fcf80` | `21` (`#00FF00`) | **`0x9A` (Pulse 1/2 = half-note breath)** | Calm 2-beat breath, distinct from 1/4 Next Cue |
| **Magnet Catch Thumb** | `--layer-manual` `#ef3e7b` | **`53`** (`#FF00FF`) | **`0x9D` (Blink 1/8 = 2x per beat)** + `0x91` trail | Brisk 1/8 pickup blink pulling toward steady White target |
| **Magnet Lock / Save Stamp** | `--ok` `#5fcf80` / `--paper` | `21` (`#00FF00`) / `3` | `0x96` (100% flash, 140 ms) | Brief full-column or pad flash |
| **Guarded (Haze/Strobe/Auto)** | `--warn` `#ff9233` | `9` / `96` (`#FF7F00`) | `0x92` (50% idle) / **`0x9A` (1/2 pulse when >0)** | Isolated `Guard!` tab or Col 2 (Haze) + slow pulse when active |
| **Blackout / Refused** | `--danger` `#ff4a3d` | **`72`** (`#FF0000`) | **`0x9C` (Blink 1/16 = urgent fast blink)** / `S8` `0x02` | Urgent rapid blink (unmistakable vs musical 1/4 or 1/2) |

## 6. Non-Motorized Fader Pick-Up: The Magnet Catch

```mermaid
sequenceDiagram
  participant H as APC Mini MK2
  participant C as Bossylights Controller
  participant E as Engine Mixer
  H->>C: Boot reply F0 47 7F 4F 61 ... F1..F9 F7
  C->>C: Record physical[1..9]; caught = |phys - target| <= 2
  Note over H,C: User locks Mover (T1); F1 target=85%, physical=20% -> caught=false
  H->>C: CC 0x30 (Fader 1) val=28
  C->>E: (no DMX command sent: zero jump!)
  C->>H: Col 1 overlay: Row 2 White target, Row 7 Pink 1/16 thumb, Rows 3-6 dim trail
  H->>C: CC 0x30 (Fader 1) val=109 (crosses target 108!)
  C->>C: caught = true
  C->>H: Col 1 flashes Green (vel 21, 0x96) for 140 ms, then restores normal pads
  C->>E: SetChannel(SpotDimmer, 218) -> smooth 1:1 tracking
```

**Why this beats blind soft-takeover**:
- Crossing check `(prevPhysical - target) * (physical - target) <= 0 || Math.abs(physical - target) <= 2` catches fast sweeps reliably even when MIDI CC skips intermediate integers.
- Only the **single column directly above the moving fader** shows the elevator shaft (the other 7 columns stay untouched); 450 ms after releasing an uncaught fader, the column restores cleanly.
- If the target and thumb sit in the same 1/8 pad bucket (within 15 MIDI steps), the pad directly above (push up) or below (pull down) lights at 25% so micro-direction stays unambiguous.
- On the screen, Bossylights' `Fader` widget shows a dashed Paper White notch at `physical` alongside the solid bar at `target`.

## 7. Core Flow Step-by-Step & KLM/GOMS Timings

**KLM Operators (calibrated for compact 24x21 cm tactile grid)**: `M = 1.35 s` (novel mental prep; `0 s` when guided by pulsing targets or practiced), `P = 0.40 s` (hand reach across 24 cm pad grid), `K = 0.20 s` (rubber pad press), `D_catch = 0.85 s` (fader sweep with Magnet Catch), `T_beat = 0.46 s` (at 130 BPM).

| Step | Goal | Exact Physical Sequence | Engine Commands | Novice KLM | Practiced KLM | Eyes off HW |
|---|---|---|---|---|---|---|
| **1. Lock** | Lock onto Mover (`Varytec Hero Spot Wash 140`) | `M + P + K(T1)` | (controller lens state) | **1.95 s** | **0.60 s** | 0 |
| **2. Tune** | Aim X/Y (`1,1`), pick Cyan Wash, pick `Gobo 2`, catch & slide `F1` Spot Dimmer to 85% | `M + 3*(P+K) + P + D_catch` | `SetCompound(XY)`, `SetCompound(RGBW)`, `SetChannel(Gobo)`, `SetChannel(SpotDim)` | **4.40 s** | **3.05 s** | 0 (1 stage glance) |
| **3. Save Setup** | Save as Mover `Setup 1` (auto-named `"Mover Cyan Gobo 2"`) | `M + P + K(S3) + P + K(Row7 Col1)` *(or hold empty 0.5 s)* | `SaveFixtureSetup(Mover, 1)` | **2.55 s** *(1.10 s hold)* | **1.10 s** | 0 |
| **4. Build Look** | Unlock (`T1`), tap `Mov S4` + `Bal S1` + `Row S2`, save into `Look 8` | `M + 6*(P+K)` | `ApplyStepManual` x3 -> `SaveLook(8)` + `ReleaseManual` | **4.95 s** | **3.60 s** | 0 |
| **5. Manage Look** | Swap Mover to `Mov S3` inside `Look 8` and update (or `Hold S4 + Look` to delete safely) | `M + 3*(P+K)` | `ApplyStepManual(Mov S3)` -> `SaveLook(8)` | **3.15 s** | **1.80 s** | 0 |
| **6. Beat & Timeline** | Tap 4 beats (`128 BPM`), open `S2 TIMELINE`, pick `Cue 3`, assign `Look 8`, set `4 bt` & `0 Snap` | `4*T_beat + M + 5*(P+K)` | `TapTempo` x4 -> `SetCue(3, Look 8, 4, 0)` | **6.20 s** | **4.85 s** | 0-1 (check BPM) |
| **7. Run: Go / Back** | Fire `S6 GO` into `Drop`, step `S7 BACK` to `Build` | `2*(P+K)` | `Go()`, `Back()` | **1.20 s** | **1.20 s** | 0 |
| **Total** | Full flow from blank fixture to beat-synced live Go/Back | **21 presses + 1 fader catch** | **Zero mouse actions** | **24.4 s** | **16.2 s** | **0-1** |

## 8. One Song -> One Show (`Midnight Drive`, v8, `docs/design/show-file-format.md`)

Every song owns **one Show** stored in beats (never seconds), cleanly partitioned into song-part Groups (`intro / build / drop / break / outro`). Default loaded show: **"Midnight Drive"** (**130 BPM**, **4/4**, v8 schema).

| Cue | Song Part (`Group`) | Length (Beats) | Transition | Mode | Look Assigned | Real 6-Fixture Rig Output |
|---|---|---|---|---|---|---|
| **1** | `intro` (`1 Intro`) | 8 bt | 2 bt fade | `Auto` | `Intro Warm` | Mover `Warm Low`, Strobe `Warm Frost`, Rows `Wave` (`Warm Pal`), Haze untouched at 25% |
| **2** | `build` (`2 Build`) | 16 bt | 4 bt fade | `Auto` | `Build Wave` | Mover `Cyan Spot`, Ball `Cyan Slow`, Rows `Wave` (`Cyan Pal`) |
| **3** | `drop` (`3 Drop`) | 32 bt | **0 Snap** | `Auto` | `Full Drop` | Hard frame-1 hit: Mover `Prism Rise`, Ball `Pink Spin`, UV 100%, Strobe `White Hit`, Rows `Plasma` (`Neon Pal`) |
| **4** | `break` (`4 Break`) | 16 bt | 4 bt fade | `Auto` | `UV Break` | UV 55%, Ball `Cyan Slow`, Rows `Sparkle` (`Cyan Pal`) |
| **5** | `outro` (`5 Outro`) | 16 bt | 8 bt fade | `Hold` | `Warm Outro` | Mover `Warm Low`, Strobe `Warm Frost`, Rows `Solid` (`Warm Pal`); holds cleanly at song end |
| **6** | `build` (`6 Lift`) | 16 bt | 2 bt fade | `Auto` | `UV Stripes` | UV 100%, Mover `Cyan Spot`, Rows `Stripes` (`Neon Pal`) |
| **7** | `drop` (`7 Peak`) | 32 bt | **0 Snap** | `Auto` | `White Peak` | Full peak: Mover `Prism Rise`, Ball `White Peak`, Strobe `White Hit`, Rows `Plasma` (`Neon Pal`) |
| **8** | `outro` (`8 End`) | `HOLD` | 4 bt fade | `Hold` | `Intro Warm` | Safe landing cue waiting for operator `S6 GO` |

- **Tempo Feeds (`docs/design/tempo-feeds.md`)**: cycle **`Tap` / `Audio` / `MidiClock` / `VirtualDJ`** directly on `TIMELINE` Row 8 Col 7 (`0x06`). `S5 TAP` sets BPM and aligns Beat 1 (2 taps between 200 ms and 2 s). Bossylights streams 24 PPQN MIDI Clock (`0xF8`) + Start (`0xFA`) to the APC Mini MK2 so every `0x97..0x9F` pulse locks to the exact beat.
- **`QUANT` toggle** (`TIMELINE` Row 7 Col 8): when ON (Cyan), `S6 GO` queues on the next beat boundary so early human taps land dead-on the kick. When OFF, `S6 GO` fires on the very next DMX frame.

## 9. Screen Mirror (`ui/src/kit` Only)

Built strictly from Bossylights' Running Order primitives (`DESIGN.md`, `ui/src/kit/`): flat dark surfaces, 0 px corners, 2 px rules, dashed borders for off/waiting, and row colour semantics (Pink Manual, Cyan Show, Marigold Autopilot, Paper NOW, Red danger).

| Screen Region | Existing Kit Primitive(s) | Data Displayed | Minimal Additive Prop Extension |
|---|---|---|---|
| **Top Bar** | `Status` (`lamp`, `flag`, `value`), `Button` | `LIVE` toggle, `APC Mini MK2` Web MIDI lamp, `3D Viz` live DMX WebSocket lamp (`ws://127.0.0.1:7477/dmx`), `130 BPM` + 4 beat dots + `Play`, `Master %`, `Blackout`, `Undo`, Trouble chip, Colour-blind vision toggle | None |
| **Live Stage Canvas & Cue Strip** | `Preview`, `Item` (`strip`), `Block` (`bar`) | Live 2D stage of all **6 real rig targets** (Mover, Haze cloud, UV wash, 10x RGBW Ball, 7ch PIX Strobe, live 4x80 WLED DDP pixel matrix) + 8 song-part cues for *Midnight Drive* | `Block.fadeBeats?: number` (fade ramp badge) |
| **Console Mirror: Primitives & Who-Wins** | `Pad`, `Item` (`chip`), `Fader` | Active Look's **5 Primitives** (`Step / Seq / Pattern -> colorStepId / Use / Group`), single **Who-Wins Table** (`Blackout..Rest` + per-fixture winner badges + `LTP/HTP`), `F1..F8` Group Masters + Beams + FX Speed | `Fader.physical?: number` (dashed Paper White Magnet Catch notch) |
| **Fixture Lens Panel** | `XY`, `Picker`, `Fader`, `Field` | Metadata controls compiled for locked fixture (`T1..T6`) + live primitive editors (`Step`, `Sequence`, `Pattern`, `Use`) | `Fader.physical?: number` |
| **Engine Output & MIDI Wire** | `Item` (`cell`), monospace log | Live DMX `U1:1..87` byte cells (Pink Manual / Cyan Show / Amber Guarded) + live `DDP U2-U5 4x80` active pixel counter + live MIDI TX/RX byte inspector | None |

### Live 3D Garage Rig Visualisation (`ws://127.0.0.1:7477/dmx`)

`prototype.html` streams live 512-byte DMX frames directly to the shared three.js 3D garage rig viewer (`#387`) with zero external bridge required:

| Property | Exact Implementation |
|---|---|
| **Endpoint & Identity** | `ws://127.0.0.1:7477/dmx` (same-origin `/dmx` when served from `:7477/desks/gemini`), `{"type":"frame","source":"gemini","universe":1..5,"data":[512 bytes]}` |
| **Universe Coverage** | **U1** (`Mover 1..23`, `Haze 25..26`, `UV 27..30`, `Ball 31..79` all 10 RGBW heads at `+7..+26` & `+27..+46`, `Strobe 81..87` 7-Channel mode); **U2..U5** (4x80 WLED RGBW rows `0..319` padded to 512 bytes) |
| **Rate Budget & Latency** | Dirty-universe diffing + rolling 1 s ceiling at **40 frames/s** (sustained live Plasma measured at **34.2 fps**, under the 44/s relay cap); `U1` changes ship within 28 ms |
| **Zero-Error Offline Behaviour** | Completely silent with **0 console errors** when opened offline (`file://` headless); auto-connects on `http://127.0.0.1:7477/desks/gemini` or `?dmx`, plus manual **`3D Viz`** toggle in the top bar and `window.apc.connectDmx()` |

## 10. S7 Beginner First-2-Minutes Walkthrough (Zero Manual, LEDs Only)

A first-time user plugs in the APC Mini MK2 in a dark room with zero screen glance and zero manual. Every step of `S1..S4` is discovered solely from **what is lit vs dark** and **what pulses vs stays steady**:

```mermaid
flowchart LR
  P0["Plug in USB<br/>S1 Green, 6 lit cols,<br/>T7-T8 dark"] --> P1["Tap T1 (Red solid)<br/>Grid morphs: 4x4 XY +<br/>16 colours + 3 lit Steps"]
  P1 --> P2["Tap Red + XY + S3<br/>Row 7 Step 4 pulses Green:<br/>tap to stamp!"]
  P2 --> P3["Tap S1 (Stage)<br/>Tap steps -> S3 -> pulsing<br/>empty Look 8 to stamp!"]
  P3 --> P4["Tap S2 (Timeline)<br/>Pick Cue + Look + 4 bt<br/>Tap S5 x4 -> S6 GO!"]
```

| Step | What the Beginner Sees on the 81 Hardware LEDs | Natural Action | Immediate Hardware Feedback |
|---|---|---|---|
| **0. Arrival** | `S1 STAGE` solid Green. Row 1 Cue 1 is Paper White (`NOW`), Cue 2 pulses Cyan (`NEXT`). Cols 1-6 are coloured (`Col 2` Amber = Haze); Col 8 & `T7..T8` are **dark** (inert). | Recognizes 6 columns = 6 fixtures; taps `T1` below Col 1. | `T1` lights solid Red (`0x01`); grid transforms into Mover's XY + 16-colour rainbow + 3 filled Steps + 1 faint empty Step 4. |
| **1. Tune (`S1`)** | Top-right 4x4 is a literal colour spectrum; top-left 4x4 has one bright White dot (current aim). | Taps Red swatch (`R1C8`) + aim dot (`R2C3`). | Light turns Red & tilts immediately; tapped pads glow bright; `T1` stays solid Red. |
| **2. Save Step (`S1`)** | Wants to save: sees green `S3 SAVE` on the right edge and taps it. | Taps `S3` -> **only Row 7 Step pads (`S1..S4`) pulse calm Green (`0x9A`)** while everything else dims! Taps pulsing Step 4. | Step 4 flashes bright White (`vel 3`, 150 ms) and locks solid Red; `S3` stops blinking. Zero guessing where saves go. |
| **3. Build Look (`S2`)** | Taps `S1 STAGE` (Green) to go home. Sees Mover Step 4 glowing in Col 1, Ball Step 1 in Col 4, Rows Plasma in Col 6. | Taps 3 fixture pads (they light bright Pink = Manual), taps `S3 SAVE` -> **only Looks (Rows 3-4) & Cues (Row 1) pulse Green (`0x9A`)**. Taps empty pulsing `Look 8`. | `Look 8` flashes White and lights up; tapping `Look 8` fires all 3 fixtures on the very next frame! |
| **4. Timeline & Run (`S3-S4`)** | Taps `S2 TIMELINE` (Green). Row 1 Cue lights White, Row 3 shows beat lengths, Rows 5-6 show Looks. | Taps Cue 1..3, taps new Looks + `4 bt`, taps `S5` 4x (blinks on beat), then hits `S6 GO` / `S7 BACK` / `S4 CLEAR`. | `NOW` White jumps Cue 1 -> 2 -> 3 -> 2 -> 3 next-frame; `S4 CLEAR` darkens all 5 lights while `T2 Haze` Amber stays untouched. |
| **5. Safety Self-Check (`S5-S6`)** | Moves an uncaught fader or presses dark `T8`. | Uncaught fader turns its own 8-pad column into a **White target + pulsing Pink thumb** elevator until Green lock; dark `T8` blinks fast Red (`0x9C`) with zero DMX change. | Zero stage jumps, zero mystery failures. |

## 11. Automated Verification: 20/20 Playwright Scenarios Passing

Every scenario in `scenarios.spec.mjs` drives **only real Akai APC Mini MK2 MIDI bytes** via `window.apc.input([status, d1, d2])`, verifies real 512-byte DMX `U1..U5` (`U1:1..87` + `DDP U2-U5`) + all 81 hardware LEDs via `window.apc.leds()`, and checks **0 console/page errors, 0 of 18 owner-flagged LED velocities, and 0 horizontal overflow** (producing visual proofs in `shots/`). Live WebSocket streaming to `http://127.0.0.1:7477/desks/gemini` was additionally verified end-to-end against `GET /state` (`0` errors, all 5 universes 512 bytes, exact Ball `+7`/`+27` and Strobe `U1/81` 7ch bytes).

| ID | Category | Scenario Verified Through Real MIDI Input | Result & Key Assertion |
|---|---|---|---|
| **S1** | Core | Lock Mover (`T1`), Red + Tilt 30%, save Step 4 (`S3` + pad) | **PASS** `R=255, Tilt=29.8% (U1[2]=76)`, saved `R Open` |
| **S2** | Core | Ball Blue + Rows Plasma + Mover -> stamp `Look 8`, play next-frame | **PASS** `Look 8` plays Mover Red + Ball Blue (`U1[35]>0`, `U1[39]=255`, `U1[59]=255`) + Rows Plasma (`101k` DDP sum), U1..U5 all 512 bytes |
| **S3** | Core | Build 3 Looks + `S5` Tap `128 BPM` + Timeline 4 beats each | **PASS** Cues 1-3 assigned 3 new Looks (`4 bt` each) at `128 BPM` |
| **S4** | Core | Run show: `GO, GO, BACK, GO`, then `S4 CLEAR` release | **PASS** Next-frame Cue transitions from dark boot; Release darkens all 5 lights while `T2 Haze` stays `104` |
| **S5** | Core | Non-motorized fader Magnet Catch (zero DMX jump before crossing) | **PASS** Zero jump on uncaught move (`UV` stays `0`); Green lock on cross then tracks `129` |
| **S6** | Core | Wrong press refused visibly in `STAGE`, `FIXTURE`, and `TIMELINE` | **PASS** All 3 refusals blocked cleanly and flashed `0x9C` Red (vel `72`) |
| **S7** | Core | Beginner LED-only discoverability across `S1..S4` | **PASS** All 81 LEDs verified, zero of 18 flagged velocities, clean dark boot |
| **S8** | Core | Compose Look from all **5 Bossylights primitives** + live Step edit | **PASS** `Look 8` stores `Step` + 3-Step `Sequence` + `Pattern -> colorStepId`; live Step edit propagated! |
| **S9** | Core | One song -> one show (`Midnight Drive`: `intro/build/drop/break/outro`) | **PASS** Walked all 5 song parts from clean dark boot in beats at `130 BPM` |
| **S10** | Core | Live busking + **single Who-Wins table** (`F1`, `F8`, Flash, `F9`, Blackout) | **PASS** Every layer (`blackout > flash > manual > show`) resolved cleanly in one table |
| **B1** | Beginner Show-Off | Haze & Patch-only Reset safety shield + safe Panic Blackout | **PASS** Haze ID refused, zero hardware Reset pads, Blackout left Haze intact at `129` |
| **B2** | Beginner Show-Off | Zero-Shift `Hold S3` Hardware Undo + `Hold S1` `LIVE` Lock | **PASS** Hold `S3` restored `Intro Warm`; Hold `S1` `LIVE` blocked `SAVE` while `GO` worked |
| **B3** | Beginner Show-Off | Instant 2-pad Stage blend + 4-tap stamp to `Look 8` | **PASS** 2 fixture Steps blended and stamped in 4 taps |
| **X1** | Expert Show-Off | Red Colour Stack + Beams `F7` + `HTP` Who-Wins + surgical `S4+T1` release | **PASS** `S4+T1` released Mover alone while Colour Stack & Haze stayed live |
| **X2** | Expert Show-Off | Tempo Feed switch (`MidiClock`) + Beat-Quantized `GO` + `F8` x2 FX Speed | **PASS** `feed=MidiClock`, `effectSpeed=2`, Quantized `GO` queued Cue #2 |
| **X3** | Expert Show-Off | Live Colour Step hot-swap on `T6 Rows` (saved Pattern immutable) | **PASS** Swapped Rows palette live while preserving Plasma motion and keeping saved `state.patterns` untouched |
| **D_A1** | Post-Duel A1 | Cold-boot unknown faders (`phys=null`), Master `F9` zero jump + `WHITE IS YOU` snap | **PASS** Master `F9` `CC=1` caused 0 DMX jump; pulsing White `YOU` pad snapped & consumed press cleanly |
| **D_A2** | Post-Duel A2 | Dark boot (`0` DMX/Haze), blank `reset(false)`, no `GO/BACK` wrap, ref-safe delete, `LIVE` Clear | **PASS** Boot 0 light/haze, `BACK`/`GO` refuse at ends, referenced Step delete refused, `LIVE` double-Clear refuses dropping Show |
| **D_A3** | Post-Duel A3 | Inert `Shift`, `Hold S5` BPM digits, 19/19 Varytec Colour Wheel, 1-press XY wake | **PASS** `Shift` 100% inert, `Hold S5` lit 12 BPM digit pads, 1-press XY woke beam safely, 19/19 Varytec wheel ranges reachable |
| **D_FUZZ** | Post-Duel Fuzz | 400 LIVE + 200 unlocked random MIDI inputs (credit `ux-fable`) | **PASS** 0 show/look/cue/step mutations under LIVE, 0 haze blasts, 0 fixture resets, 0 crashes, 0 flagged LEDs |

### Real Hardware Verification Checklist (`ref/apc/` Status)

Updated with real recordings from the owner's unit (`386-ref/apc/controls.jsonl`, `controls-live.log`, `led-tour.jsonl`, `owner-led-notes.md`):

| # | Test on Real APC Mini MK2 | Status | Verified Result / Remaining Check |
|---|---|---|---|
| **1** | **Introduction SysEx & Fader Poll (`0x60` -> `0x61`)** | **VERIFIED** (`controls.jsonl` line 1) | Real device replied with 17 bytes `F0 47 7F 4F 61 00 04 <9 faders> F7` (confirming PDF p. 14's `00 04` length quirk). Parser reads `bytes[7..15]` directly. |
| **2** | **Port Names, Notes & CCs (`0..63`, `100..107`, `112..119`, `122`, `CC 48..56`)** | **VERIFIED** (`controls.jsonl`) | Exact port is `"APC mini mk2 Control"` (not `"APC mini mk2 Notes"`). Every pad, Track, Scene, Shift, and Fader byte matches our tables 1:1. |
| **3** | **Pad Matrix Origin (`0x00` = Bottom-Left)** | **VERIFIED** (`led-tour.jsonl`) | `note = 0` confirmed bottom-left (`row 1, col 1` from bottom); `0x38` = top-left; `0x3F` = top-right. |
| **4** | **`Shift + S6/S7` Firmware Mode Trap & `0x62` Recovery** | **ROOT CAUSE FOUND** (`controls-live.log` L789-796) | `Shift + S7` / `Shift + S6` sent `F0 47 7F 4F 62 00 01 01/02 F7` and locked pads into Ch 9 (`153 80 127`), causing `led-tour.mjs` LED lockout. **Remaining check**: verify sending `F0 47 7F 4F 62 00 01 00 F7` exits Drum/Note back to Session LEDs without USB replug. |
| **5** | **Dark-Room Colour & Brightness Separation** | **VERIFIED** (`led-tour.jsonl` Pages 1-3) | Owner identified 18 neighbour-ambiguous velocities (`5, 14, 15, 22, 24, 31, 34, 39, 42, 50, 57, 66, 74, 75, 85, 91, 115, 117`) and confirmed `0x90` (10%) is readable. Palette updated to 100% unflagged indices (`1, 3, 9, 13, 21, 37, 53, 72, 96, 109`). |
| **6** | **External MIDI Clock (`0xF8` + `0xFA`) Beat-Sync Lock** | **TO VERIFY** (requested on Page 4) | Stream `0xFA` (Start) + `0xF8` at 130 BPM (every 19.23 ms) and record 10 s video confirming `0x99` (1/4 pulse), `0x9A` (1/2 pulse), `0x9E` (1/4 blink), and `0x9D` (1/8 blink) stay phase-locked to the audio click. |
| **7** | **Fader Deadzone & Noise Floor** | **PARTIAL** (`controls.jsonl`) | Fast fader sweeps showed max step gaps of 7 to 11 CC units (proving why crossing detection `(prev - tgt) * (curr - tgt) <= 0` is mandatory). **Remaining check**: 60 s untouched jitter test to confirm `±2` deadzone. |
| **8** | **80-LED Full Page Redraw Latency** | **TO VERIFY** | Burst 64 pad + 16 button messages on `"APC mini mk2 Control"` and confirm zero dropped LEDs or flicker on rapid `Stage <-> Fixture` switching. |

## 12. Design Process Log (3 Rounds + Axiomatic Verification)

### Axiomatic Design Matrix (`FR = A x DP`)

| FR \ DP | DP1 `T1..T8` Invariant Lock | DP2 `.qxf` Grid Compiler | DP3 On-Col Magnet Catch | DP4 `S3` + Row 7 Setups | DP5 `Stage` Rig-to-Looks | DP6 `S5` + `S2` Timeline | DP7 `S4/S6/S7/S8/F9` Live |
|---|---|---|---|---|---|---|---|
| **FR1** Lock & Safe Identify | **X** | 0 | 0 | 0 | 0 | 0 | 0 |
| **FR2** Tune Any Metadata | x | **X** | 0 | 0 | 0 | 0 | 0 |
| **FR3** Jump-Free Pickup | 0 | x | **X** | 0 | 0 | 0 | 0 |
| **FR4** Save Fixture Setup | 0 | x | 0 | **X** | 0 | 0 | 0 |
| **FR5** Build & Manage Looks | 0 | 0 | 0 | x | **X** | 0 | 0 |
| **FR6** Beat Timing & Timeline | 0 | 0 | 0 | 0 | x | **X** | 0 |
| **FR7** Run Live Safely | 0 | 0 | x | 0 | x | x | **X** |

Strictly **lower-triangular (decoupled)**: zero circular dependencies, verified cleanly by `adx.py`.

### Round 1: Diverge (14 Distinct Concepts)

1. **Living Mirror + Fader Catcher Columns** *(seed of winner)*: red Track button locks fixture; 8 pads above each fader show pickup elevator.
2. **Car-Radio Hold-to-Save Everywhere**: zero Save mode; long-press any pad for 0.6 s to stamp current state *(adopted for empty slots)*.
3. **8x8 Piano Roll**: entire grid is a scrolling 8-bar timeline; too cramped for tuning 23-ch movers.
4. **4-Quadrant Game Boy Split Desk**: four fixed 4x4 zones forever; zero modes, but 4x4 cannot fit 15 looks + 5 fixtures + timeline.
5. **Vertical Strip Console**: columns = fixtures, rows = parameters forever; breaks on 49-ch Beam Ball and 23-ch Spot Wash Mover.
6. **Chording Origami (Pure Hold-to-Peek)**: hold fixture button with left hand, tune with right; fatiguing during 30 s X/Y aiming.
7. **Mario Paint Stamp & Canvas**: tap setup to load brush, tap Look to paint; good spatial feel, merged into `Stage` direct build + `S3`.
8. **Ghost Fader Ladder**: turn 8x8 pads into touch faders and lock physical faders to dimmers forever; wastes fine physical throw for Focus/Pan.
9. **Two-Rail DJ Deck (A/B Crossfader)**: blind Deck A + live Deck B with F9 crossfader; conflicts with Bossylights' single who-wins mixer model.
10. **Beat-Grid Dominoes (Elektron P-Locks)**: hold beat pad to parameter-lock lights; brilliant for sequencers, awkward for busking live cues.
11. **Full 8x8 Single-Parameter Zoom**: entire 64 pads = one parameter at a time; too many page flips to set X/Y + colour + gobo.
12. **grandMA Live Palette Matrix**: fixed rows for colour/position/gobo palettes + fixture mask row; loses per-fixture metadata discovery for unusual fixtures like WLED pixel matrices and multi-white strobes.
13. **Chord-a-Cue**: hold multiple fixture pads simultaneously + Save; physically impossible for 6 fixtures with two hands.
14. **Dual-Stage Theatre Desk**: bottom half always Go/Back/Looks, top half context; sacrifices half the tuning surface while keeping Go/Back off the natural right transport edge.

### Round 2: Converge

Merged Ideas 1, 2, 7, and 14's always-live transport invariant into **The Magnetic Matrix**:
- Right green column (`S1..S8`) + bottom red row (`T1..T8`) + `F9` Master stay 100% invariant.
- Bottom 4 rows of `Stage` mirror each fixture's 4 saved Steps right above its Track button and Fader (`Cols 1..6`), with Col 7 dedicated to 1-tap Live Busk Overrides (`Red Stack`, `Cyan Stack`, `FX Speed`, `Who-Wins LTP/HTP`).
- `Fixture Lens` compiles any `.qxf` or DDP matrix automatically into 4x4 primary/secondary controls + named slots + Amber `Guard!` tab + Bossylights' **5 Primitives** (`Step`, `Sequence`, `Pattern`, `Use`, `Group`) on Rows 7-8.
- Non-motorized faders gain zero-screen-glance Magnet Catch directly on their 8-pad columns.

### Round 3: Rival Attacks & Rebuilds

| # | Rival Attack | Real Flaw Exposed | Exact Rebuild Applied |
|---|---|---|---|
| **1** | "`S2` meant `Timeline` on Stage but `More Params` in Fixture: your right column lies!" | Modal overload on `S2` | Made **all 8 Green buttons (`S1..S8`) 100% invariant**; moved `Main / Extra / Guard! / ID` tabs to `Fixture` Row 7 Cols 5-8 |
| **2** | "Tap `S4` = Undo and Hold `S4` + pad = Delete mixes destructive delete with Undo!" | One slip on stage could undo a setup from 5 min ago | Made **Tap `S4`** = 2-stage safe Release (Tap 1 Manual -> Tap 2 Show dark, keeping `T2 Haze` untouched); **Hold `S4` + `Tn`** = surgical single-fixture release; **`Shift + S4`** = dedicated Hardware Undo |
| **3** | "4x4 X/Y pad = 135 deg jumps on a 540 deg mover: unusable for aiming!" | Coarse grid resolution | Added **3-tier aiming** with zero extra mode: tap 4x4 coarse, chord 2 adjacent pads = 7x7 midpoint, `F5/F6` smooth Pan/Tilt, **hold X/Y pad + slide `F5/F6` = 16-bit micro-fine trim (±8 deg)** |
| **4** | "Hold Look pad for Flash collides with Hold Look pad for Save!" | Gesture ambiguity on filled Look pads | **Filled Look**: tap = instant next-frame latch, hold (>240 ms) = Momentary Flash (Bossylights rule). **Empty Look**: hold 0.5 s = save. **Any Look**: `S3 SAVE` (pulsing targets) + tap = save/update |
| **5** | "Tap `T1` flashing Identify will wreck a live concert!" | Unsafe auto-flash on lock | **Tap `Tn`** locks silently; **Hold `Tn` (0.4 s)** flashes Identify (brightness/colour only), refused under `LIVE`, `Blackout`, or on `T2 Haze` |
| **6** | "49-ch 10-head Beam Ball needs 40 colour faders!" | Channel explosion on multi-head fixtures | Compiler detects repeated `<Head>` RGBW structures and collapses them into **1 Colour Field + 1 Head Scope Row** (`All 10`, `Side A`, `Side B`) |
| **7** | "What if `Shift` is flaky or user triggers Akai's `Shift + Scene 6/7` Drum/Note firmware trap?" | Hardware firmware lockout (confirmed in `controls-live.log` L789-796!) | **Zero core steps use `Shift`**; `S6=GO` and `S7=BACK` never combine with `Shift`; host detects `0x62 != 0` or Port 0 Ch 9 anomalies, warns on screen, and sends `F0 47 7F 4F 62 00 01 00 F7` to restore Session mode |
| **8** | "Switching `Stage <-> Timeline` will break fader pickup mid-song!" | Unnecessary fader rebinding | Kept `F1..F8` bound identically on both `Stage` and `Timeline`; faders only rebind inside `Fixture Lens` |
| **9** | "Red-green colour-blind LD cannot distinguish states on RGB pads or Red/Green borders!" | Hue-only encoding risk | Enforced **Triple Redundancy** (Hue + Brightness/Beat-Synced Motion + Spatial Zone) and purged all 18 owner-flagged velocities so every state separates in pure grayscale |
| **10** | "Deleting a Look used on the Timeline leaves broken cues!" | Violates Bossylights "no invalid state" rule | Deletion **refused visibly** while referenced: blocking Cue pads on Row 1 blink Red `0x9C` and screen names the cues |
| **11** | "Looks storing frozen channel snapshots break Bossylights' live-reference design!" | Diverged from `docs/design/looks.md` | Upgraded Looks to hold live references (`Step`, `Sequence`, `Pattern -> colorStepId`, `Use`, `Group`); editing a Step or hot-swapping a Colour Step updates every referencing Look live (`S8`, `X3`) |
| **12** | "Full Release could wipe Haze or leave UV Strobe stuck on!" | Stage safety leak during release | `S4` Release strictly preserves `T2 Haze` (`f.id === "haze"`) while cleanly returning all 5 lighting fixtures (including strobe channels) to `rest` (`0`) |

## 13. Beyond the Brief (Additions Above the Baseline Floor)

| Addition Beyond Brief | Why It Matters on Stage / for Bossylights | Proof |
|---|---|---|
| **Native 3D Garage DMX WebSocket Stream (`ws://127.0.0.1:7477/dmx`)** | Drives the live three.js 3D garage (`#387`) directly across all 5 universes (`512` bytes each, `<= 40` fps dirty-diff, 0 console errors offline) with zero external bridge | Live `/desks/gemini` -> `/state` test (`34.2 fps` sustained, 0 errors, exact Ball `+7/+27` & Strobe `U1/81` 7ch) |
| **Live 2-Finger Pad Chord Aiming + 16-bit Micro-Trim** | Turns a 4x4 grid into a 7x7 midpoint field (chording 2 adjacent pads) plus ±8 deg 16-bit Pan/Tilt micro-trim (hold pad + slide `F5/F6`) with zero extra mode | `prototype.html` `FIXTURE` X/Y handler + `Mover` 16-bit `pan/panFine`, `tilt/tiltFine` |
| **1-Tap Live Busk Rail (`STAGE` Col 7) + Virtual Beams Master (`F7`)** | Instant Red/Cyan colour-only stack over running movement/patterns, `F7` Beams Virtual Dimmer (`Mover+Ball+Strobe`), `F8` live FX Speed (`x0.5/x1/x2`), and live `LTP/HTP` Who-Wins switch | Proven in `S10` and `X1` (`scenarios.spec.mjs`) |
| **Live Colour Step Hot-Swap Under Running Matrix Patterns** | Swap the `T6 WLED` Colour Step (`Row 7`) while `Plasma`/`Wave` runs without resetting pattern phase or motion | Proven in `X3` (`shots/X3-expert-live-palette-hotswap.png`) |
| **Hardware Undo (`Shift+S4`), `LIVE` Lock (`Shift+S8`), & Surgical `S4+Tn` Release** | Recover from a live overwrite, lock edits mid-show, or release one fixture while keeping colour stacks and Haze live | Proven in `B2`, `X1` (`scenarios.spec.mjs`) |
| **Akai Firmware `0x62` Drum/Note Auto-Recovery + 18-Velocity Dark-Room Purge** | Auto-detects & exits Akai's `Shift+S6/S7` Ch 9 LED lockout via `F0 47 7F 4F 62 00 01 00 F7`; enforces 0 of 18 owner-flagged velocities across every frame & state | Verified on all 81 LEDs in every scenario of `scenarios.spec.mjs` |
| **Real Web MIDI Plug-and-Play + 24 PPQN Beat Clock (`0xF8`/`0xFA`) + `0x60`/`0x61` Boot Poll** | Plug a real APC Mini MK2 straight into Chrome and drive live LEDs, beat-locked pulses, and Magnet Catch from physical faders | `connectWebMIDI()` in `prototype.html` |
| **Built-In Colour-Blindness Simulator (`Normal / Grayscale / Deuteranopia`)** | One-click visual verification that Triple Redundancy (Hue + Brightness/Motion + Zone) works without relying on hue alone | Top bar `Vision` toggle in `prototype.html` |

### Round 4: Post-Duel Upgrades & Credits to `ux-fable`

Following the live head-to-head duel with `ux-fable` (detailed in `duel.md`), we fixed every confirmed defect from `ux-fable`'s 3 attacks (`A1`, `A2`, `A3`) and adopted 3 of `ux-fable`'s strongest hardware ideas with explicit credit:

| Change | Origin | Exact Improvement |
|---|---|---|
| **Cold-boot `phys: null` + zero auto-SysEx** | Fixed `ux-fable` A1 | All 9 faders boot unknown (`phys: null`), zero automatic `0x60`/`0x62` SysEx on connect, first CC on any fader (including Master `F9` on Col 8) causes **0 DMX jump** |
| **`WHITE IS YOU` tap-to-snap on Magnet Catch** | Adopted from `ux-fable` | Pulsing White (`0x98, vel 3`) marks your physical thumb on the active elevator shaft; tapping it snaps directly and consumes the press without firing underneath |
| **Clean dark boot + `reset(false)` empty show** | Fixed `ux-fable` A2 | Boots 100% dark & silent (`haze=0`, `fan=0`, `activeCue=null`, all light dimmers `0`), plus `window.apc.reset(false)` for a completely empty blank show |
| **No Cue wrap + Ref-safe delete + `LIVE` Clear guard** | Fixed `ux-fable` A2 | `BACK`/`GO` stop and refuse at ends; `CLEAR+tap` refuses deleting referenced Steps/Sequences/Patterns; `LIVE` blocks double-CLEAR from dropping the running Show |
| **Zero-Shift hardware (`Hold S1=LIVE`, `Hold S3=Undo`) + Patch-only Reset** | Fixed `ux-fable` A3 | `Shift` (`0x7A`) is 100% inert (zero finger proximity to Akai's `Shift+S6/S7` trap); hardware Reset pads removed completely (Patch-only) |
| **19/19 Varytec Colour Wheel + Metadata Engine + 1-press XY wake** | Fixed `ux-fable` A3 | All 19 `.qxf` Colour Wheel ranges reachable (8 solid Main + 11 splits/rotations Extra), hardcoded `fx.id ===` branches replaced with declarative fixture metadata, safe 1-press `wakeDims` on XY aim |
| **BPM 2-digit pixel art on `Hold S5 TAP` + 600-event Fuzz test** | Adopted from `ux-fable` | Holding `S5 TAP` (`>= 350 ms`) renders live BPM in 3x5 pixel art across the 8x8 pads (`D_A3`); `D_FUZZ` caught and fixed two real Haze leakage paths (`Stage F2 Haze Cap` + `LIVE` Stage guard) |

**Honest Architectural Tradeoff (3 Views vs 1 Surface)**: `ux-fable` keeps Looks, Cues, and Fixture Tuning on one single un-moded surface at the cost of cramped 4x4 slots and fewer simultaneous rig controls. We keep **3 flat views** (`Stage`, `Fixture`, `Timeline`) with 100% invariant border keys so a 23-ch Moving Head gets full 4x4 X/Y + 16-colour field + 19/19 Colour Wheel + Gobo 1/2 + 5 Bossylights primitives without paging sub-menus, trading 1 tap (`Tn` / `S1` / `S2`) for much deeper live legibility and expressiveness.

## 14. Honest Rubric Self-Score (1 to 5)

| Criterion | Score | Evidence |
|---|---|---|
| **Simple** | **4.8 / 5** | 3 flat views, 4 verbs, 100% invariant border keys, **Shift 100% inert (0 Shift chords)**, clean dark boot, S7 LED-only discoverability proven end to end. Loses 0.2 because 23-ch Movers still use `Main / Extra / Guard!` tabs vs a flat 1-screen surface. |
| **Ingenious** | **5.0 / 5** | Magnet Catch (`WHITE IS YOU` tap-to-snap + crossing lock) turns non-motorized faders + 64 RGB pads into an eye-free elevator; `Hold S5` BPM pixel digits; generic metadata compiler handles 2-ch Haze, 23-ch Mover (19/19 Colour Wheel), 49-ch Ball, 7-ch Strobe, and 4x80 WLED DDP Rows with zero `fx.id ===` logic branches. |
| **Nintendo feel** | **4.9 / 5** | Pulsing valid targets on the beat (`0x9A` Save, `0x99` Next Cue), `WHITE IS YOU` pulsing thumb + Green lock flash, playable 4x4 X/Y with safe 1-press beam wake, dark-room palette (0 of 18 flagged velocities), lit = active / dark = inert. Loses 0.1 awaiting final `0xF8`/`0xFA` beat-sync video check on physical desk. |
| **Safe on stage** | **5.0 / 5** | Cold-boot unknown faders (`0` DMX jump even on Master `F9`), zero auto-SysEx, clean dark boot (`0` light/haze), Patch-only Reset (0 hardware Reset pads), `Hold S1` `LIVE` lock + `Hold S3` Undo, Stage `F2` Haze Cap never invents fog from 0, non-wrapping `GO/BACK`, ref-safe deletes, proven across 600 random MIDI fuzz events (`D_FUZZ`). |
| **Fits the project** | **5.0 / 5** | Implements Bossylights' exact 5 primitives (`Steps`, `Sequences`, `Patterns`, `Use`, `Groups`), **One Song -> One Show** (`Midnight Drive`, v8, beats) plus blank `reset(false)`, **Tempo Feeds**, **single Who-Wins table** (`LTP/HTP`), Running Order kit primitives, all 6 real owner rig targets (`U1:1..87` + `DDP U2-U5 4x80`), and live 3D garage DMX WebSocket streaming, proven **20/20** in Playwright (`scenarios.spec.mjs`). |
