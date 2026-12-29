"""Makes songs.json: real songs with the data of their analysis. For 3 songs there is a waveform (0 to 63, 20 values for each second), for the others the energy of each bar.
Reads harness/out/phase-lab/MOCKS/data2.js and the files of the analysis, and changes nothing there. Run: python3 -I theorylab/src/round4/make_songs.py"""
import json, re
from pathlib import Path

HERE = Path(__file__).resolve().parent
FINAL = Path.home() / "Library/Application Support/QLC+/edm-analysis/final"
SIGNS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
text = (HERE.parents[2] / "harness/out/phase-lab/MOCKS/data2.js").read_text()
data = json.loads(text[text.index("window.PM2 = ") + 13:].rstrip().rstrip(";"))
packed = lambda values: "".join(SIGNS[min(63, round(63 * x / max(values)))] for x in values)

songs = []
for x in data["songs"]:
    final = json.loads((FINAL / f"{x['id']}.json").read_text())
    artist, name = re.sub(r"( \d{4})?( \[.*\])?$", "", x["title"]).split(" - ", 1)
    title, version = re.match(r"(.*?)(?: \(([^()]*)\))?$", name).groups()
    # Bar 1 is the first full bar of the song. The analysis can start later: a dot is a bar with no value.
    bar, start = final["grid"]["period"] * 4, final["grid"]["first_downbeat"]
    before = int((start + 0.05) / bar)
    song = {"id": x["id"], "title": title, "artist": artist, "version": version or "", "bpm": round(final["grid"]["bpm"], 1), "period": final["grid"]["period"], "first": round(start - before * bar, 4), "length": x["duration"],
            "phases": [[round(p["start"], 3), p["label"].capitalize()] for p in final["sections"]], "energy": "." * before + packed(final["bars"]["energy"])}
    if x["id"] in data["detail"]:
        song["wave"] = packed(data["detail"][x["id"]]["peaks"]["values"])
    songs.append(song)
(HERE / "songs.json").write_text(json.dumps(songs, ensure_ascii=False, separators=(",", ":")))
print(len(songs), "songs,", (HERE / "songs.json").stat().st_size, "bytes")
