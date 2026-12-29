# The ranges of the channels, for ranges.json. make-library.py calls it. Each function is a calculation.
# A range is [name, kind, more], and `more` has only what the file says: c colours, g picture, k shake, t turn (1 clockwise, -1, 0 stop), u the way of an amount (1 slow to fast, -1 fast to slow), d degrees, f facets, h [low, high] in Hz, w the shape of a strobe, half a place between 2 slots of the wheel, g2 its second picture, p the prism is in the light while it turns.
import json, re, collections

PRESETS = {
    "ShutterOpen": ("open", {}), "ShutterClose": ("closed", {}), "PrismEffectOff": ("open", {}), "PrismEffectOn": ("prism", {}),
    "LampOn": ("control", {}), "LampOff": ("control", {}), "SilentModeOn": ("control", {}), "SilentModeOff": ("control", {}), "SilentModeAutomatic": ("control", {}),
    "RotationStop": ("turn", {"t": 0}), "RotationClockwise": ("turn", {"t": 1}), "RotationCounterClockwise": ("turn", {"t": -1}), "RotationIndexed": ("angle", {"u": 1}), "ColorWheelIndex": ("angle", {"u": 1}),
    "RotationClockwiseSlowToFast": ("turn", {"t": 1, "u": 1}), "RotationClockwiseFastToSlow": ("turn", {"t": 1, "u": -1}), "RotationCounterClockwiseSlowToFast": ("turn", {"t": -1, "u": 1}), "RotationCounterClockwiseFastToSlow": ("turn", {"t": -1, "u": -1}),
    "SlowToFast": ("level", {"u": 1}), "FastToSlow": ("level", {"u": -1}), "SmallToBig": ("level", {"u": 1}), "BigToSmall": ("level", {"u": -1}), "NearToFar": ("level", {"u": 1}), "FarToNear": ("level", {"u": -1}),
}
WAVES = {"Strobe": {}, "StrobeRandom": {"w": "random"}, "Pulse": {"w": "pulse"}, "RampUp": {"w": "up"}, "RampDown": {"w": "down"}}
# A name that says the colour.
HUES = {"white": "#ffffff", "red": "#ff0000", "orange": "#ff7000", "amber": "#ffa000", "yellow": "#ffff00", "lime": "#a0ff00", "green": "#00ff00", "turquoise": "#00ffb0", "cyan": "#00ffff", "blue": "#0000ff", "indigo": "#4000ff", "violet": "#8000ff", "purple": "#8000ff", "lavender": "#b080ff", "magenta": "#ff00ff", "pink": "#ff60a0", "uv": "#4000c0", "ctb": "#c0d8ff", "cto": "#ffc070", "aquamarine": "#40ffc0", "salmon": "#ff8060", "gold": "#ffc000", "fuchsia": "#ff00a0", "rose": "#ff4080", "aqua": "#00ffff", "ultraviolet": "#4000c0"}
SHADES = r"(?:light|dark|deep|medium|bright|pale|primary|sky|warm|cold|cool|pure|full|congo|pastel|fire|full)"
KEEP = {"RGB", "RGBW", "RGBA", "RGBWA", "CMY", "CTO", "CTB", "CTC", "CCT", "UV", "LED", "LEDS", "DMX", "PWM", "FX", "CW", "WW", "NW", "TV", "HSV", "HSI", "CRI", "SD", "ID", "HTP", "HMI", "BPM", "IR", "VDIM", "LCD", "DJ", "XY", "HTI", "MSR", "PAL", "NTSC", "RDM", "II", "III", "IV", "LEE", "RGBWAUV", "RGBAW", "RGBL", "HF", "BSW"}

def hue(name):
    """The colour that a name says, or None."""
    n = name.strip().lower()
    if m := re.fullmatch(rf"(?:{SHADES} )*(\w+)(?: (?:\d+|beam|light|filter))?", n): return HUES.get(m.group(1)) or kelvin(n)
    if m := re.match(r"r:? ?(\d+)[;, ]+g:? ?(\d+)[;, ]+b:? ?(\d+)", n): return "#" + "".join(f"{min(255, int(x)):02x}" for x in m.groups())
    return kelvin(n)
def kelvin(n):
    m = re.fullmatch(r"(?:(?:white|cto|ctb|cct|colou?r temp\w*\.?|warm white|cold white|cool white)[ :-]*)?(?:\d+:? )?(\d{4,5}) ?k(?:elvin)?", n)
    if not m: return None
    k = int(m.group(1)); return "#ffb060" if k < 3000 else "#ffc888" if k < 4000 else "#ffe4c4" if k < 5200 else "#ffffff" if k < 7000 else "#d4e4ff"
def hues(name):
    """The 2 colours of a split name: Red/orange, White + red."""
    two = [hue(x) for x in re.split(r"\s*(?:/|\+|,|&| and )\s*", name.strip()) if x]
    return two if len(two) == 2 and all(two) else None

FAST, SLOW, TO = r"(?:fast(?:er|est)?|max(?:imum)?|high)", r"(?:slow(?:er|est)?|sow|min(?:imum)?|low)", r"\s*(?:to|too|-+>?|=>|>+|<|→|–|\.\.+|…|~|/|,|\s)\s*(?:the )?"
UP = rf"(?:speed )?(?:from |with )?\(?\b{SLOW}{TO}{FAST}\b\)?|\bs ?(?:>|->|-) ?f\b|\b(?:with )?(?:an )?increas(?:ing|e)(?: in)?(?: speed)?\b|\bspeed(?: is)? increas(?:ing|es)\b|\bslow > fast\b"
DOWN = rf"(?:speed )?(?:from |with )?\(?\b{FAST}{TO}{SLOW}\b\)?|\bf ?(?:>|->|-) ?s\b|\b(?:with )?(?:a )?decreas(?:ing|e)(?: in)?(?: speed)?\b|\bspeed(?: is)? decreas(?:ing|es)\b"
SPAN = r"-?\d+(?:[.,]\d+)?\s*(?:%|°|º|hz|s|ms|k)?\s*(?:to|-+>?|–|→|\.\.+|…|~|<)\s*[+<]?\s*-?\d+(?:[.,]\d+)?\s*(?:%|°|º|hz|fps|bpm|s\b|ms|k\b)"
AMOUNT = rf"{SPAN}|\b(?:small|narrow|near|wide|big|far|dark|closed?|open|out|in|off|cold|warm|soft|hard|0) ?(?:to|->|→|…|=>) ?(?:big|wide|far|near|narrow|small|bright|open|closed?|in|out|on|warm|cold|hard|soft|full|\d+ ?%)\b|^(?:master )?dimmer$|^dimming$|^intensity$|^brightness$|\bspeed$|^speed\b(?! ?\d)|sensitivity$|\b(?:min|max)\b.*[<>]|linear(?:ly)?$|\badjust"

def words(raw):
    """The name as an operator reads it: the known faults of the files repaired."""
    n = " ".join(re.sub(r"<br ?/?>|_|\u00a0", " ", raw).split())
    for a, b in ((r"\bpre-?programmed (?=\w+ (?:show|program))", ""), (r"\bbuit-?in\b", "built-in"), (r"\b(?:programm?e?|pr\.|prog\.?|prg\.?)(?=\s?\d|\s|$)", "program "), (r"\bcolor", "colour"), (r"\bcolours?(?=\d)", "colour "), (r"\bcol\.? ?(?=\d)", "colour "), (r"\b(?:gb|gob)\.? ?(?=\d)", "gobo "), (r"\b(gobo|macro|effect|auto|flow|rainbow|show|chase|pattern|sound|speed|program|step|scene)(?=\d)", r"\1 "),
                 (r"\bclock wise\b", "clockwise"), (r"\b(?:anti|counter)[ -]?clock[ -]?wise\b|\bc-?cw\b|\bcounter[ -]cw\b", "counter-clockwise"), (r"\bcw\b(?= (?:rot|slow|fast|gobo|prism|spin|scroll|\())|(?<=rotation )\bcw\b|(?<=rotate )\bcw\b|(?<=scroll )\bcw\b|(?<=indexing )\bcw\b|^cw$", "clockwise"),
                 (r"\brot\.? ?(?=gobo|\d)", "rotating "), (r"\bshak(?:ing|es|e effect)\b", "shake"), (r"\bauto matic", "automatic"), (r"\bsecs?\b\.?", "s"), (r"\bno\. ?(?=\d)", ""), (r"\bmultic", "multi-c"), (r"\s+([,;:)])", r"\1"), (r"\(\s+", "(")):
        n = re.sub(a, b, n, flags=re.I)
    n = re.sub(r"^\(([^()]*)\)$", r"\1", re.sub(r"(\d) ?° ?k\b", r"\1K", n, flags=re.I))
    return " ".join(re.sub(r"(\d)k\b", r"\1K", re.sub(r"(\d) ?hz\b", r"\1 Hz", n, flags=re.I)).split())
def sentence(n):
    """1 capital at the start. A short form such as RGBW stays."""
    loud = n.upper() == n and len(re.findall(r"[A-Z]{3,}", n)) > 0
    def one(m):
        w = m.group(0)
        if w in ("Hz", "K"): return w
        if w.upper() in KEEP: return w.upper() if w.isupper() or w.upper() in ("CTO", "CTB", "RGB", "RGBW", "UV", "LED", "DMX", "CMY") else w
        return w.lower() if (w.isupper() and (loud or len(w) > 3 or w in ("ON", "OFF", "OUT", "IN", "ALL", "NO", "AND", "TO", "RED", "FAN", "PAN", "MIX", "MAX", "MIN", "RUN"))) or w.istitle() and len(w) > 1 else w
    n = re.sub(r"[A-Za-zé]+", one, n); return n[:1].upper() + n[1:]
def tidy(n):
    n = re.sub(r"\(\s*[,;-]*\s*\)|\[\s*\]", "", n); n = re.sub(r"\s*[,;:(<>=/-]+\s*$|^\s*[,;:)/>-]+\s*(?=\D)", "", n); n = re.sub(r"\b(?:from|with|in)$", "", n.strip())
    n = re.sub(r"^\(([^()]*)\)$", r"\1", n)
    if n.count("(") > n.count(")"): n += ")"
    if n.count(")") > n.count("("): n = n.replace(")", "", 1)
    return " ".join(n.split())

def turn(n):
    return -1 if re.search(r"counter|anti|backward|reverse|\bleft\b|\binverse", n) else 1 if re.search(r"clockwise|forward|\bright\b", n) else None
def kind(l, n, preset, one, two, wide, turns):
    """What a range is: its kind and more. `n` is its repaired name in small letters."""
    way = 1 if re.search(UP, n) else -1 if re.search(DOWN, n) else 0; stop = re.search(r"\bstop|\bno (?:\w+ )?(?:rotation|movement|scroll)|\bstatic$", n)
    if re.fullmatch(r"no function|not used|unused|reserved|nothing", n) and not preset.startswith(("Color", "Shutter", "PrismEffect", "RotationStop")): preset = one = two = ""
    if m := re.fullmatch(r"(Strobe|Pulse|RampUp|RampDown|StrobeRandom)(SlowToFast|FastToSlow|Frequency|FreqRange)?", preset):
        more = dict(WAVES[m.group(1)]); how = m.group(2)
        if how in ("SlowToFast", "FastToSlow"): more["u"] = 1 if how == "SlowToFast" else -1
        elif how == "FreqRange": more["u"] = 1 if (number(two) or 0) >= (number(one) or 0) else -1; more["h"] = sorted([number(one) or 0, number(two) or 0])
        elif way: more["u"] = way
        if how == "Frequency" and number(one): more["h"] = [number(one)] * 2
        return "strobe", more
    if preset == "PrismEffectOff" and re.fullmatch(r"prism on", n): preset = "PrismEffectOn"
    if preset == "PrismEffectOn" and re.search(r"\boff$|^open$|\bout$", n): preset = "PrismEffectOff"
    if preset in PRESETS:
        k, more = PRESETS[preset]; more = dict(more)
        if k == "prism" and number(one): more["f"] = int(number(one))
        if k == "level" and l == "s" and re.search("strob|flash", n): k = "strobe"
        return k, more
    if preset.startswith("Reset"): return "control", {}
    if preset in ("ColorMacro", "ColorDoubleMacro") and one:
        c = [one.lower()] + ([two.lower()] if preset == "ColorDoubleMacro" and two else [])
        if "blackout" in n or l == "s" and c == ["#000000"]: return "closed", {}
        if l == "G" and re.search(r"gobo|shake|\[", n) and "[open]" not in n: return "gobo", {"c": c, **({"k": 1, "u": way or 1} if "shake" in n else {})}
        return ("open" if re.match(r"(?:open|no function|no colour|full white)\b", n) and c == ["#ffffff"] else "colour"), {"c": c}
    if re.search(r"rainbow", one) or l == "C" and re.search(r"rainbow|colou?r (?:rotation|scroll|cycl|fad|chang|transit|cross)", n): return "rainbow", {**({"t": turn(n)} if turn(n) else {}), **({"u": way or 1} if way or wide >= 24 and not re.search(r"\d", n) else {})}
    if preset.startswith("Gobo") or one.endswith(("svg", "png")):
        if one.endswith("open.svg") and not re.search(r"\d", n) or not one and re.search(r"\bopen\b|no gobo", n): return "open", {}
        shake = preset == "GoboShakeMacro" or "shake" in n; more = {"g": one} if one.endswith((".svg", ".png")) and not one.endswith("open.svg") else {}
        return "gobo", {**more, **({"k": 1, "u": way or 1} if shake and (way or wide > 3) else {"k": 1} if shake else {})}
    # No preset: only the words are left.
    if re.fullmatch(r"(?:\W*|null|none|nothing|unused.*|not? used|not functional|empty.*|free|reserved.*|tbd|see manual|-+|no (?:function|effect|change|action|operation|macro|program).*|no(?:t|n)[ -]?func.*|not? (?:assigned|active|available).*|idle|safe|normal|standard|disabled?|deactivated)", n): return ("open" if l in "GXF" and not re.search("unused|reserved|tbd|used", n) else "none"), {}
    if re.search(r"\breset|re-?calibrat|\blamp\b|ignition|^fans?\b(?: (?:speed|auto|on|off|mode|control|high|low|silent|quiet).*)?$|display|\bhom(?:e|ing)\b", n): return "control", {}
    if re.search(r"\bblack-?out\b|^(?:shutter )?clos(?:e|ed)\b(?! ?(?:to|->|-|…|→))|^(?:shutter|led|light|lamp|laser)s? (?:off|closed?)$|^dark$", n): return "closed", {}
    if l == "X" and stop and "rotat" in n: return "turn", {"t": 0}
    if l in "GXFi" and re.match(r"(?:(?:gobo |prism |frost |iris |beam (?:mode )?|(?:colour )?wheel )*open\b(?! ?(?:to\b|->|-|…|→|\(\d|/ ?(?!hole|white)))|.*\(open\)|(?:no (?:prism|gobo|frost)|(?:prism|frost|gobo)s? (?:off|out|excluded|open))(?!.*(?:>|→|…|full|inserted))|off$|out$|white\b)", n) or l == "s" and re.match(r"(?:.*\bopen$|open\b(?! ?(?:to|->|-|…|→))|(?:strobe )?off$|no strobe|(?:light|leds?|shutter|full|lamp|always)?s? ?on$|full (?:on|beam|light))", n): return "open", {}
    if l == "C" and re.match(r"open\b(?!.*(?:/|\+))", n): return "open", {"c": ["#ffffff"]}
    if n in ("off", "on"): return ("none" if n == "off" else "program"), {}
    if l in "GXCi" and re.search(r"\bindex|\bposition(?:ing)?\b|\d ?°", n) and not re.search(r"rotation speed", n): return "angle", ({"u": 1} if wide > 6 and (re.search(rf"index|positioning|{SPAN}", n)) else {})
    if l in "GXC" and (stop or re.search(r"rotat|clockwise|\bspin|scroll|rolling|^(?:forwards?|backwards?|reverse)\b(?!.*(?:chang|gobo|colour))", n)) and not (l == "G" and re.search(r"gobo ?\d", n)) and not (l == "X" and re.search(r"macro|gobo", n)):
        more = {"t": 0} if stop else {"t": turn(n) or 1}
        if l == "X" and re.search(r"\bprism|facet", n) and not turns and not stop: more["p"] = 1
        if not stop and (way or wide >= 16 and not re.search(r"\d$", n)): more["u"] = way or 1
        return "turn", more
    if l == "X" and re.search(r"prism|facet|linear", n) and not re.search(r"macro", n):
        m = re.search(FACETS, n); return "prism", ({"f": int(m.group(1))} if m and 1 < int(m.group(1)) < 33 else {})
    if l == "G" and re.search(r"\bgobo", n) and not re.search(r"macro|program|chang|select|^\D*speed$", n):
        shake = "shake" in n; return "gobo", {**({"k": 1} if shake else {}), **({"u": way or 1} if way or shake and wide > 3 else {})}
    if l == "C" or hue(n) and l not in "drgbwaulcmy":
        c = hues(n) or ([hue(n)] if hue(n) else None)
        if c: return "colour", {"c": c}
        if l == "C" and re.fullmatch(r"(?:multi-)?colour \d+", n): return "colour", {}
    if re.search(r"\bstrob|\bflash|\bpuls|\blightning", n) and l in "steiF" and not re.search(r"\d$|\boff\b|program|macro", n):
        more = {"w": "random"} if "random" in n else {"w": "pulse"} if "puls" in n else {}
        hz = re.search(r"(\d+(?:\.\d+)?)[^\d]{0,9}?(\d+(?:\.\d+)?) ?(?:hz|flash|fps)", n)
        return "strobe", {**more, **({"u": way or 1} if way or wide >= 24 else {}), **({"h": sorted(map(float, hz.groups()))} if hz else {})}
    if re.search(r"\b(?:off|disabled)$", re.sub(r"\s*\(.*", "", n)): return "none" if re.search(r"^\W*off", n) else "program", {}
    if l in "PT" and wide >= 64: return "level", {"u": 1}
    if "sound" in n or "music" in n or "audio" in n: return "sound", ({"u": way or 1} if way or "sensitivity" in n else {})
    if way or wide >= 6 and re.search(AMOUNT, n): return "level", {"u": way or (-1 if re.search(r"^(?:max|\d*[1-9]\d* ?%|big|wide|far|open)\b.*(?:min|0 ?%|small|narrow|near|closed?)$", n) else 1)}
    if l in "dzfiF" and wide >= 100 and not re.search(r"\d", n): return "level", {"u": 1}
    return "program", {}
def number(t):
    m = re.search(r"\d+(?:\.\d+)?", t or ""); return float(m.group(0)) if m else None

PLAIN = {"turn": {1: "Clockwise", -1: "Counter-clockwise", 0: "Stop", None: "Rotation"}, "open": "Open", "closed": "Closed", "none": "No function", "strobe": "Strobe", "level": "Amount", "angle": "Angle", "rainbow": "Rainbow", "prism": "Prism", "control": "Control", "sound": "Sound", "program": "Program", "gobo": "Gobo", "colour": "Colour"}
def name(l, n, k, more, wheel):
    """The short name. The slider says slow and fast, so the name does not."""
    low = n.lower()
    if k == "open" and l in "sGi" and "shake" not in low: return "Open"
    if k == "open" and l in "XF" and wheel: return "No prism" if l == "X" else "No frost"
    if k == "closed": return "Blackout" if "black" in low else "Closed"
    if k == "none": return "Off" if low in ("off", "disabled", "deactivated") else "Not used" if re.search("reserved|used|tbd|free|manual|empty|functional", low) else "Normal" if low in ("normal", "standard", "safe") else "No function"
    if k == "turn":
        if more["t"] == 0: return "Stop"
        if "u" in more: return ("Wheel " if wheel and l in "GC" else "Prism " if more.get("p") else "") .strip() + (" " if wheel and l in "GC" or more.get("p") else "") + ("clockwise" if more["t"] > 0 else "counter-clockwise") if wheel and l in "GC" or more.get("p") else PLAIN["turn"][more["t"]]
    if "u" in more or more.get("k"):
        for x in (UP, DOWN): n = re.sub(x, " ", n, flags=re.I)
        n = re.sub(r",? (?:from|with) [^,]+ to .*$", "", n) if re.search(r"\w{3}.*,? (?:from|with) ", n) else n
        n = re.sub(r"\((?:speed|[^()]*\bhz\)?)|\b(?:speed|velocity)\s*$|\b(?:in|of|with) (?:the )?speed\b", " ", n, flags=re.I) if k in ("gobo", "strobe", "rainbow") else n
        n = re.sub(r"^shake gobo (\S+)|^gobo shake (\d\S*)", lambda m: f"Gobo {m.group(1) or m.group(2)} shake", tidy(n), flags=re.I)
        if k == "gobo" and more.get("k") and "shake" not in n.lower(): n += " shake"
    if k == "level" and not re.search(r"\w", n) and re.search(r"fast|speed", low): n = "Speed"
    if k == "angle" and "u" in more and re.search(r"index", low): n = "Angle"
    if k == "strobe": n = re.sub(r"^(?:strobe )?(?:effect|speed|rate|frequency)$", "Strobe", tidy(re.sub(r"\bstrob(?:ing|oscope)\b", "strobe", n, flags=re.I)), flags=re.I)
    n = tidy(n)
    if len(n) > 34: n = tidy(re.sub(r"\s*\([^)]*\)", "", n)) or n
    if len(n) > 44: n = n[:43].rsplit(" ", 1)[0].rstrip(" ,;:-(") + "…"
    return sentence(n) if re.search(r"\w", n) else ""

FACETS = r"(\d+)[ -]?(?:facet|x\b|fold|face|sided|way|-?prism)"
def ranges(l, caps, channel=""):
    """The ranges of 1 channel: [name, kind, more, from, to]. `caps` has [from, to, text, preset, first, second]."""
    raw = [words(t) for _, _, t, *_ in caps]; heads = {re.match(r"([\w ]+): ", t).group(1) if re.match(r"([\w ]+): ", t) else None for t in raw}
    if len(heads) == 1 and None not in heads: raw = [t.split(": ", 1)[1] for t in raw]
    if l in "GX": raw = [re.sub(r"\bcw\b", "clockwise", t, flags=re.I) for t in raw]
    turns = not any(re.search(r"facet|\bprism$", t.lower()) for t in raw); out = []
    for (a, b, _, preset, one, two), t in zip(caps, raw):
        k, more = kind(l, t.lower(), preset, one, two, b - a + 1, turns); more = {x: v for x, v in more.items() if v is not None}; out.append([t, k, more, a, b])
    # Fast to slow, stop, slow to fast with no word for the way: the second part turns to the other side.
    for i, r in enumerate(out):
        mate = next((x for x in out[:i] if x[1] == r[1] and x[1] in ("turn", "rainbow") and x[2].get("u") and x[2]["u"] == -r[2].get("u", 0) and x[2].get("t") == r[2].get("t")), None)
        if mate and turn(r[0].lower()) is None and turn(mate[0].lower()) is None: mate[2]["t"] = 1; r[2]["t"] = -1
    wheel = any(k in {"G": ("gobo",), "C": ("colour",), "X": ("prism",), "F": ("level",)}.get(l, ()) for _, k, *_ in out)
    for r in out:
        t, k, more = r[:3]; plain = PLAIN[k]; r[0] = name(l, t, k, more, wheel) or (plain[more.get("t")] if k == "turn" else plain); r[0] = r[0][:1].upper() + r[0][1:]
    if l == "X":
        real = any(k in ("prism", "open") or "p" in m for _, k, m, *_ in out); f = re.search(FACETS, channel.lower())
        for _, k, m, *_ in out:
            m.pop("p", None)
            if k == "turn" and real and m["t"]: m["p"] = 1
            if f and (k == "prism" or "p" in m) and 1 < int(f.group(1)) < 33: m.setdefault("f", int(f.group(1)))
    # A place between 2 gobos has the pictures of both.
    if l == "G":
        pic = {r[0].lower(): r[2].get("g") for r in out if r[1] in ("gobo", "open") and not r[2].get("k")}
        for r in out:
            two = re.split(r" ?(?:/|→|->|,|\+) ?", r[0].lower())
            if r[1] in ("gobo", "program") and "g" not in r[2] and len(two) == 2 and all(x in pic for x in two): r[1] = "gobo"; r[2].update({x: pic[t] for x, t in zip(("g", "g2"), two) if pic[t]}, half=1)
    # The same for a place between 2 colours of the wheel.
    if l == "C":
        hexes = {r[0].lower(): r[2]["c"][0] for r in out if len(r[2].get("c", ())) == 1}
        for r in out:
            two = re.split(r" ?(?:/|→|->|,|\+|&| and ) ?", r[0].lower())
            if r[1] in ("colour", "program") and len(two) == 2 and all(x in hexes for x in two) and (r[1] == "program" or len(r[2].get("c", ())) == 2): r[1] = "colour"; r[2]["c"] = [hexes[x] for x in two]
        one = {r[2]["c"][0] for r in out if len(r[2].get("c", ())) == 1}
        for r in out:
            if r[1] == "colour" and len(r[2].get("c", ())) == 2 and one >= set(r[2]["c"]): r[2]["half"] = 1
    # Angles: the degrees that the text says.
    angles = [r for r in out if r[1] == "angle"]
    for r, t in zip(out, raw):
        if r[1] == "angle" and (d := re.findall(r"(?<![\d.])(-?\d+(?:[.,]\d+)?) ?(?:°|º|deg)", t)):
            r[2]["d"] = [float(x.replace(",", ".")) for x in (d[0], d[-1])]
            if len(angles) > 1 and "u" in r[2]: r[0] = f"{d[0]}° to {d[-1]}°"
    # A choice needs its own name: the second Blue that is not the same blue is Blue 2.
    seen = collections.Counter(); taken = {r[0] for r in out}; first = {}
    for r in out:
        if r[1] in ("open", "closed", "none") or r[2].get("t") == 0: continue
        n = r[0]; seen[n] += 1
        if seen[n] > 1:
            while (x := f"{n} ({seen[n]})") in taken: seen[n] += 1
            r[0] = x; taken.add(x)
    # 2 parts side by side that say the same are 1 range.
    joined = []
    for r in out:
        if joined and joined[-1][:3] == r[:3] and "u" not in r[2]: joined[-1][4] = r[4]
        else: joined.append(r)
    return joined

FITS = {"G": ("gobo",), "C": ("colour",), "X": ("prism",), "s": ("strobe", "open", "closed"), "F": ("level", "open"), "z": ("level",), "f": ("level",), "i": ("level", "open")}
# The letters with a control for each channel. The intensity, the colour channels, pan and tilt have 1 control for all channels.
OWN = "CGXeksvzfFihnot"
WORDS = {"z": "zoom", "f": "focus", "F": "frost", "i": "iris", "v": "speed", "s": "strobe"}
class Table:
    """Each different thing 1 time, with its number."""
    def __init__(self): self.at, self.all = {}, []
    def __call__(self, x):
        key = json.dumps(x, sort_keys=True)
        if key not in self.at: self.at[key] = len(self.all); self.all.append(x)
        return self.at[key]

class Ranges:
    def __init__(self): self.items, self.lists, self.names, self.pictures, self.types = Table(), Table(), Table(), Table(), {}
    def list(self, l, caps, channel):
        """The number of the list. A list is numbers: [width, item] or, for a name with a number, [width, item, number]. A row of `n` ranges that count up is [-n, width, item, first number]."""
        out = []
        for n, k, more, a, b in ranges(l, caps, channel):
            more = {**more, **{x: self.pictures(more[x].rsplit(".", 1)[0]) for x in ("g", "g2") if x in more}}
            m = re.search(r"\d+", n); item = self.items([n[:m.start()] + "#" + n[m.end():] if m and str(int(m.group(0))) == m.group(0) else n, k] + ([more] if more else [])); no = int(m.group(0)) if m and "#" in self.items.all[item][0] else None
            last = out[-1] if out else None
            if last and no is not None and last["no"] is not None and (last["w"], last["item"], last["no"] + last["n"]) == (b - a + 1, item, no): last["n"] += 1
            else: out.append({"w": b - a + 1, "item": item, "no": no, "n": 1})
        return self.lists([x for r in out for x in ([-r["n"]] if r["n"] > 1 else []) + [r["w"], r["item"]] + ([] if r["no"] is None else [r["no"]])])
    def add(self, key, channels, modes):
        """`channels`: [name, letter, caps] of a type. `modes`: the names of the channels of each mode, in their order. The best channel of a letter is first. A channel with no ranges has the list -1. Each mode has the row of each channel that has a control of its own."""
        rows, seen = [], set()
        for i, (n, l, caps) in enumerate(channels):
            if l not in OWN or n in seen: continue
            seen.add(n); caps = [[max(0, a), min(255, b), *x] for a, b, *x in sorted(caps)]; kinds = [r[1] for r in ranges(l, caps)] if caps else []
            plain = len(kinds) < 2 and (not kinds or kinds[0] in ("level", "none", "program"))
            rows.append((l, 0 if plain else -sum(k in FITS.get(l, ()) for k in kinds), plain, WORDS.get(l, "") not in n.lower(), i, n, -1 if plain else self.list(l, caps, n)))
        if not rows: return
        rows.sort(); at = {r[5]: n for n, r in enumerate(rows)}
        self.types[key] = ["".join(r[0] for r in rows), [self.names(words(r[5])) for r in rows], [r[6] for r in rows], [[at[n] for n in m if n in at] for m in modes]]
    def data(self): return {"items": self.items.all, "lists": self.lists.all, "names": self.names.all, "gobos": self.pictures.all, "types": self.types}
