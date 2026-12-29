# Makes library.json for the mockup from the fixture files of the repository: maker, name, kind, modes with 1 letter for each channel, and the slots of the wheels.
# Also ranges.json: what each part of the values of a channel does. make_gobos.py then makes the pictures.
import base64, glob, gzip, json, os, re, sys, xml.etree.ElementTree as X
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
from make_ranges import Ranges
ROOT = os.path.join(os.path.dirname(__file__), "../../../fixtures/qlcplus")
tag = lambda e: e.tag.split("}")[-1]
P = {"IntensityMasterDimmer":"d","IntensityDimmer":"d","IntensityRed":"r","IntensityGreen":"g","IntensityBlue":"b","IntensityWhite":"w","IntensityAmber":"a","IntensityUV":"u","IntensityCyan":"c","IntensityMagenta":"m","IntensityYellow":"y","IntensityLime":"l","PositionPan":"P","PositionTilt":"T","PositionPanFine":".","PositionTiltFine":".","SpeedPanTiltSlowFast":"v","SpeedPanTiltFastSlow":"v","ShutterStrobeSlowFast":"s","ShutterStrobeFastSlow":"s","BeamZoomSmallBig":"z","BeamZoomBigSmall":"z","BeamFocusNearFar":"f","BeamFocusFarNear":"f","ColorMacro":"C","ColorWheel":"C","GoboWheel":"G","PrismRotationSlowFast":"X"}
G = {"Intensity":"d","Colour":"C","Gobo":"G","Speed":"v","Prism":"X","Shutter":"s","Beam":"z","Effect":"e","Maintenance":"k","Nothing":"-","Pan":"P","Tilt":"T"}
def letter(c, strobe):
    p = c.get("Preset") or ""; n = (c.get("Name") or "").lower()
    if p in P: return P[p]
    if p.endswith("Fine"): return "."
    g = next((x for x in c if tag(x) == "Group"), None); t = (g.text or "").strip() if g is not None else ""; low = next((x.text for x in c if tag(x) == "Colour"), None)
    if g is not None and g.get("Byte") == "1": return "."
    if t == "Speed" and (strobe or "flash" in n): return "t" if "dur" in n or "length" in n or "time" in n else "s"
    for w, l in (("mic","h"),("sens","h"),("fan","n"),("haze","o"),("fog","o"),("smoke","o"),("strob","s"),("shutter","s"),("zoom","z"),("focus","f"),("gobo","G"),("prism","X"),("frost","F"),("iris","i"),("speed","v" if t in ("Pan","Tilt","Speed") and ("pan" in n or "tilt" in n) else "e"),("macro","e"),("program","e"),("scene","e"),("auto","e"),("reset","k")):
        if w in n: return l
    if t == "Intensity" and low: return {"Red":"r","Green":"g","Blue":"b","White":"w","Amber":"a","UV":"u","Cyan":"c","Magenta":"m","Yellow":"y","Lime":"l"}.get(low,"d")
    return G.get(t, "e")
# A wheel with names and no colour values: the names say the colour.
HUES = {"white":"#ffffff","open":"#ffffff","red":"#ff0000","orange":"#ff7000","amber":"#ffa000","yellow":"#ffff00","lime":"#a0ff00","green":"#00ff00","turquoise":"#00ffb0","cyan":"#00ffff","blue":"#0000ff","indigo":"#4000ff","violet":"#8000ff","purple":"#8000ff","lavender":"#b080ff","magenta":"#ff00ff","pink":"#ff60a0","uv":"#4000c0","ctb":"#c0d8ff","cto":"#ffc070"}
def hue(name):
    m = re.fullmatch(r"(?:light |dark |deep |medium |bright |pale |primary |sky )?(\w+)(?: \d+)?", name.strip().lower()); k = re.fullmatch(r"(\d{4}) ?k", name.strip().lower())
    return HUES.get(m.group(1)) if m and m.group(1) in HUES else ("#ffc070" if int(k.group(1)) < 4500 else "#ffffff") if k else None
def slots(r, ch):
    # The colours and the gobos of the first wheel of each: name, the middle of the slot in percent, and the colour.
    got = {}
    for c in (e for e in r if tag(e) == "Channel"):
        l = ch.get(c.get("Name"))
        if l not in "CG" or l in got: continue
        list = [((k.text or "").strip()[:22], round((int(k.get("Min")) + int(k.get("Max"))) / 5.1, 1), k.get("Res1") or (l == "C" and hue(k.text or "")) or None) for k in c if tag(k) == "Capability" and ((k.get("Preset") == "ColorMacro" or hue(k.text or "")) if l == "C" else k.get("Preset") == "GoboMacro" or re.match(r"(open|gobo ?\d+)$", (k.text or "").strip().lower()))]
        list = [x for i, x in enumerate(list) if x[0] not in [y[0] for y in list[:i]]]
        if len(list) > 1: got[l] = [[n, p] + ([h] if l == "C" else []) for n, p, h in list[:16] if l == "G" or h]
    return got
def caps(c):
    """The ranges of a channel as they are in the file: from, to, text, preset and its 2 values."""
    return [(int(k.get("Min")), int(k.get("Max")), k.text or "", k.get("Preset") or "", k.get("Res1") or "", k.get("Res2") or "") for k in c if tag(k) == "Capability"]
out = {}; parts = Ranges()
for f in sorted(glob.glob(ROOT + "/*/*.qxf")):
    try: r = X.parse(f).getroot()
    except X.ParseError: continue
    one = lambda n: next((e.text for e in r if tag(e) == n), "") or ""
    ch = {e.get("Name"): letter(e, one("Type") == "Strobe") for e in r if tag(e) == "Channel"}
    modes, used = [], []
    for m in (e for e in r if tag(e) == "Mode"):
        cs = sorted((int(c.get("Number")), (c.text or "")) for c in m if tag(c) == "Channel"); s = "".join(ch.get(n, "e") for _, n in cs)
        heads = [[int(c.text) for c in h if tag(c) == "Channel"] for h in m if tag(h) == "Head"]
        if s and len(s) <= 512: modes.append([m.get("Name"), s] + ([heads] if len(heads) > 1 else [])); used.append({n for _, n in cs})
    if modes: out.setdefault(one("Manufacturer"), []).append([one("Model"), one("Type"), modes] + ([w] if (w := slots(r, ch)) else [])); parts.add(f"{one('Manufacturer')}/{one('Model')}", [(e.get("Name"), ch[e.get("Name")], caps(e)) for e in r if tag(e) == "Channel"], used)
out["Generic"].insert(0, ["Dimmer", "Dimmer", [["1 channel", "d"]]])
json.dump(out, open(os.path.join(os.path.dirname(__file__), "library.json"), "w"), ensure_ascii=False, separators=(",", ":"))
# 1.8 MB of text: compressed, because the page loads it. ranges.js reads it.
text = json.dumps(parts.data(), ensure_ascii=False, separators=(",", ":")).encode()
json.dump({"gzip": base64.b64encode(gzip.compress(text, 9, mtime=0)).decode()}, open(os.path.join(os.path.dirname(__file__), "ranges.json"), "w"))
n = sum(map(len, out.values())); print(len(out), "makers", n, "types", os.path.getsize(os.path.join(os.path.dirname(__file__), "library.json")))
import collections; print(collections.Counter(t[1] for l in out.values() for t in l).most_common(16))
for a, b in (("Stairville","Beam Ball"),("Varytec","Hero Spot Wash"),("Cameo","Thunderwash 600 UV"),("Stairville","Hz-200"),("Eurolite","PIX Strobe Frost"),("Stairville","LED PAR 56")):
    print([ (t[0], t[1], [(m[0], m[1], len(m[2]) if len(m)>2 else 0) for m in t[2]][:4]) for t in out.get(a, []) if b.lower() in t[0].lower()][:2])
