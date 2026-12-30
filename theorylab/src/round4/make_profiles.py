# Makes profiles.json from the input profiles of QLC+ (Apache License 2.0): maker, model, and for each control its name, its kind (k button, f fader, n knob) and its channel in QLC+.
# Run: python3 make_profiles.py ~/Desktop/projects/qlcplus/resources/inputprofiles. The 2 controllers that crates/midi/profiles has come from there, and "Generic MIDI" is a list that grows.
import glob, json, os, sys, xml.etree.ElementTree as X
KIND = {"Button": "k", "Next Page": "k", "Previous Page": "k", "Page Set": "k", "Slider": "f", "Knob": "n", "Encoder": "n"}
OWN = {"Akai-APCMini-mk2.qxi", "Novation-LaunchPadMiniMK3.qxi", "Generic-MIDI.qxi"}
out, tag = [], lambda e: e.tag.split("}")[-1]
for f in sorted(glob.glob(os.path.join(os.path.expanduser(sys.argv[1]), "*.qxi"))):
    if os.path.basename(f) in OWN: continue
    root = X.parse(f).getroot(); one = lambda e, n: next(((c.text or "").strip() for c in e if tag(c) == n), "")
    if one(root, "Type") != "MIDI": continue
    out.append([one(root, "Manufacturer"), one(root, "Model"), [[one(c, "Name"), KIND[one(c, "Type")], n] for n, c in sorted({int(c.get("Number")): c for c in root if tag(c) == "Channel"}.items())]])
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "profiles.json"), "w"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "profiles", sum(len(p[2]) for p in out), "controls")
