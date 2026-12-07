#!/usr/bin/env bash
set -euo pipefail

REPO="abossard/bossylights"
PARENT=391
OUT="research/ux-review/issues/published.json"

create_and_link() {
  local idx="$1"
  local file="$2"
  local title="$3"
  local labels="$4"
  local summary="$5"

  local url
  url=$(gh issue create --repo "$REPO" --title "$title" --body-file "$file" --label "$labels")
  local num="${url##*/}"
  local db_id
  db_id=$(gh api "repos/$REPO/issues/$num" --jq '.id')
  gh api -X POST "repos/$REPO/issues/$PARENT/sub_issues" -F "sub_issue_id=$db_id" --silent
  jq -n \
    --arg idx "$idx" \
    --argjson number "$num" \
    --argjson id "$db_id" \
    --arg title "$title" \
    --arg labels "$labels" \
    --arg summary "$summary" \
    --arg url "$url" \
    --arg file "$file" \
    '{idx: $idx, number: $number, id: $id, title: $title, labels: $labels, summary: $summary, url: $url, file: $file}'
}

TMP=$(mktemp)
{
  create_and_link "01" "research/ux-review/issues/01-dual-beam-hybrid-patching.md" \
    "Patch headless dual-beam fixtures without refusing colour wheels or merging beams" \
    "bug,severity:critical,review:architecture,area:fixtures,needs-triage" \
    "Varytec 140 2in1 16/23-Ch refused at patch; 12-Ch merges Spot, Wash, and CTO dimmers"

  create_and_link "02" "research/ux-review/issues/02-emitter-dedup-and-effects-cellkind.md" \
    "Preserve dual-white and 5+ colour emitters in rig and effects instead of deduplicating or returning NoCell" \
    "bug,severity:critical,review:architecture,area:fixtures,needs-triage" \
    "WW+CW drops Cold White; Eurolite 25/26-Ch grid fails NoCell; 782 RGBAWUV/RGBL modes zeroed"

  create_and_link "03" "research/ux-review/issues/03-channel-role-travel-and-range-lowering.md" \
    "Unify Channel::function and Channel::role and derive fade-vs-jump and positional Travel from range data" \
    "bug,severity:high,review:architecture,area:fixtures,needs-triage" \
    "352 dimmers ignore Blackout/Master; Beam Ball Tilt spins past 75%; variable ranges snap to midpoint"

  create_and_link "04" "research/ux-review/issues/04-head-resilience-and-double-dimming.md" \
    "Degrade broken QLC+ Head indices cleanly, catch shifted heads, and eliminate shared-dimmer double-dimming" \
    "bug,severity:high,review:architecture,area:fixtures,needs-triage" \
    "Eurolite 32-Ch fails whole file; 33-Ch drives Frost as Blue; 367 multi-head modes double-dim to 25%"

  create_and_link "05" "research/ux-review/issues/05-wire-metadata-api-v13-and-command-parity.md" \
    "Expose lowered compounds on API_VERSION 13, generate commands.ts from engine-api.ts, and cut command lockstep" \
    "kind:task,severity:critical,review:architecture,area:foundation,needs-triage" \
    "Wire strips lowered shapes; API v12 already spent on legacy schema; 89/103 catalog commands unverified"

  create_and_link "06" "research/ux-review/issues/06-metadata-control-compiler-and-rig-viz.md" \
    "Replace 24 hardcoded looks.step.* rows with a metadata step control compiler and drive rig-viz from Rust metadata" \
    "kind:task,severity:critical,review:ux,area:looks,needs-triage" \
    "Catalog hardcodes Spot/Wash moving head; rig-viz hardcodes 6 kinds, 4-byte RGBW, and duplicate JS QXF parser"

  create_and_link "07" "research/ux-review/issues/07-desktop-cold-start-defaults-and-recovery.md" \
    "Give desktop cold start bundled fixtures, a persisted show path, 5+ universes, and version-mismatch recovery" \
    "bug,severity:critical,review:ux,area:first-five-minutes,needs-triage" \
    "shell omits --fixtures/--show, defaults to 4 universes, exits silently on 2nd launch, dead-ends other_version"

  create_and_link "08" "research/ux-review/issues/08-show-file-trouble-and-live-save-recovery.md" \
    "Surface ShowFile::LeftAlone and NotSaved in UI trouble states and allow live save recovery without restart" \
    "bug,severity:critical,review:reliability,area:project,needs-triage" \
    "UI drops show status; autosave dies for process life; Stop falsely promises file saved automatically"

  create_and_link "09" "research/ux-review/issues/09-inout-transports-and-add-lights-race.md" \
    "Add real transport fields to In/Out, allow offline or non-blinking Add lights, and fix AddFixture + Identify race" \
    "kind:task,severity:high,review:ux,area:outputs,needs-triage" \
    "In/Out omits DDP IP/RGBW/spans and USB picker; Add lights blocks hazer/offline; talk queue races edit worker"

  create_and_link "10" "research/ux-review/issues/10-blackout-pad-traps-and-crash-safe-latch.md" \
    "Fix Blackout and pad release past 350 ms, emit SetBlackoutLatch, and derive UI state from the engine" \
    "bug,severity:critical,review:ux,area:playback,needs-triage" \
    "upLong and pointercancel wedge latched blackout/pads; UI reload snaps latched blackout bright"

  create_and_link "11" "research/ux-review/issues/11-topbar-overflow-44px-targets-and-catalog-reviews.md" \
    "Fit the top bar inside 1024 px with 44 px live targets, remove native selects, and close all 8 owner catalog reviews" \
    "bug,severity:high,review:ux,area:view,needs-triage" \
    "Top bar overflows +127 px at 1280 and +81 px at 1024; live targets <44 px; 8 owner reviews and stale mockups open"

  create_and_link "12" "research/ux-review/issues/12-live-holds-fault-alerts-and-tap-safety.md" \
    "Unify raw channel holds, output fault alerts, mid-show output recovery, and Tap tempo safety during live sets" \
    "bug,severity:high,review:ux,area:playback,needs-triage" \
    "Tap #1 jumps beat and locks out VirtualDJ; raw holds invisible on Console/DMX; LIVE blocks SetOutput recovery"

  create_and_link "13" "research/ux-review/issues/13-fader-pickup-controller-profiles-and-guard.md" \
    "Add engine FaderPickup state machine, declarative controller profiles, and Guard! surface modes" \
    "kind:task,severity:critical,review:ux,area:surface,needs-triage" \
    "Non-motorized faders slam DMX on boot/page switch; no profile schema; #386 UX rules need graduation"

  create_and_link "14" "research/ux-review/issues/14-learn-stage-isolation-and-typed-midi.md" \
    "Isolate Learn clicks from stage output, support compound controls, and replace flat MIDI strings with a typed schema" \
    "kind:task,severity:high,review:ux,area:surface,needs-triage" \
    "Learn wait fires pads live; conflict wipes old target without Undo; drops MIDI channel, 14-bit CC, relative encoders"

  create_and_link "15" "research/ux-review/issues/15-cross-spec-coupling-and-invariants.md" \
    "Resolve 5 cross-spec coupling contradictions across Overlaps, LIVE/Lock, global highest, and audio.input Undo" \
    "kind:task,severity:high,review:architecture,area:foundation,needs-triage" \
    "adx.py verifies 9 FRs x 7 DPs coupled design; 5 conflicting rules across specs, tick.rs, and catalog"
} > "$TMP"

jq -s '.' "$TMP" > "$OUT"
rm -f "$TMP"
jq -r '.[] | "#\(.number) [\(.idx)] \(.title)"' "$OUT"
