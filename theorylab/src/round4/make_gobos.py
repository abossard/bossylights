# Makes gobos.json: the gobo pictures that ranges.json names, each 1 time, 128 by 128 points, light on black. Run it after make-library.py.
# The pictures are from QLC+ (resources/gobos, Apache License 2.0, https://github.com/mcallegari/qlcplus). They are smaller and have fewer grey levels here.
# It needs rsvg-convert, magick and cwebp. The argument is the folder with the pictures of QLC+.
import base64, concurrent.futures, gzip, json, os, subprocess, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__)); SOURCE = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else "~/Desktop/projects/qlcplus/resources/gobos"); SIZE = 128
run = lambda *a: subprocess.run(a, check=True, capture_output=True).stdout
names = json.loads(gzip.decompress(base64.b64decode(json.load(open(f"{HERE}/ranges.json"))["gzip"])))["gobos"]
def picture(name, tmp):
    """Light where the source is transparent or bright. A picture with colours keeps them. Outside the disc there is no light."""
    big, flat, webp = (f"{tmp}/{name.replace('/', '-')}{x}" for x in ("-big.png", "-flat.png", ".webp")); svg = f"{SOURCE}/{name}.svg"
    if os.path.exists(svg): run("rsvg-convert", "-w", str(SIZE * 2), "-h", str(SIZE * 2), svg, "-o", big)
    else: run("magick", f"{SOURCE}/{name}.png", "-background", "white", "-flatten", "-filter", "Mitchell", "-resize", f"{SIZE * 2}x{SIZE * 2}!", big)
    colour = float(run("magick", big, "-background", "white", "-flatten", "-colorspace", "HCL", "-channel", "G", "-separate", "-format", "%[fx:mean]", "info:")) > 0.04
    edge = 117 if os.path.exists(svg) else 112 # of 128: many sources have a light line round their disc
    r = SIZE - 1; disc = ["(", "-size", f"{SIZE * 2}x{SIZE * 2}", "xc:black", "-fill", "white", "-draw", f"circle {r},{r} {r},{r - edge}", ")", "-compose", "Multiply", "-composite", "-gravity", "center", "-crop", f"{edge * 2}x{edge * 2}+0+0", "+repage"]
    tone = [] if colour else ["-colorspace", "Gray", "-level", "18%,92%"]
    run("magick", big, "-background", "white", "-flatten", *tone, *disc, "-filter", "Box", "-resize", f"{SIZE}x{SIZE}", *([] if colour else ["+dither", "-posterize", "6"]), flat)
    run("cwebp", "-quiet", *(["-q", "55", "-m", "6"] if colour else ["-lossless", "-z", "9"]), flat, "-o", webp)
    return base64.b64encode(open(webp, "rb").read()).decode()
with tempfile.TemporaryDirectory() as tmp, concurrent.futures.ThreadPoolExecutor(8) as pool: data = list(pool.map(lambda n: picture(n, tmp), names))
json.dump(dict(zip(names, data)), open(f"{HERE}/gobos.json", "w"), separators=(",", ":"))
print(len(names), "pictures", os.path.getsize(f"{HERE}/gobos.json"))
