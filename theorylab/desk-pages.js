import { readFile } from "node:fs/promises";

const DESKS = ["fable", "gemini"];
const desksRoot = new URL("../research/386-apc-midi/", import.meta.url);
const fontsRoot = new URL("../ui/src/kit/fonts/", import.meta.url);
const FONTS = ["Archivo-wdth-wght.ttf", "BigShouldersDisplay-wght.ttf"];
const socket = new URL("./src/desk/desk-socket.js", import.meta.url);

const localFonts = `<style>
@font-face { font-family: Archivo; src: url("fonts/${FONTS[0]}") format("truetype"); font-weight: 100 900; font-stretch: 62% 125%; }
@font-face { font-family: "Big Shoulders Display"; src: url("fonts/${FONTS[1]}") format("truetype"); font-weight: 100 900; }
</style>`;

// Each desk page of the #386 bake-off: the kit's own fonts in place of Google Fonts,
// and the socket shim before the desk's own script.
async function deskPage(name) {
  const [html, shim] = await Promise.all([
    readFile(new URL(`${name}/prototype.html`, desksRoot), "utf8"),
    readFile(socket, "utf8"),
  ]);
  return html
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)\.com[^>]*>\n?/g, "")
    .replace(/<head(\s[^>]*)?>/i, (head) => `${head}\n<script>${shim}</script>\n${localFonts}`);
}

export function deskPages() {
  return {
    name: "desk-pages",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? "").split("?")[0];
        const page = /^\/desks\/(\w+)\.html$/.exec(path)?.[1];
        const font = /^\/desks\/fonts\/([\w-]+\.ttf)$/.exec(path)?.[1];
        if (DESKS.includes(page)) {
          res.setHeader("Content-Type", "text/html");
          res.end(await deskPage(page));
        } else if (FONTS.includes(font)) {
          res.setHeader("Content-Type", "font/ttf");
          res.end(await readFile(new URL(font, fontsRoot)));
        } else next();
      });
    },
    async generateBundle() {
      for (const name of DESKS) {
        this.emitFile({ type: "asset", fileName: `desks/${name}.html`, source: await deskPage(name) });
      }
      for (const font of FONTS) {
        const licence = font.replace(".ttf", ".licence.txt");
        this.emitFile({ type: "asset", fileName: `desks/fonts/${font}`, source: await readFile(new URL(font, fontsRoot)) });
        this.emitFile({ type: "asset", fileName: `licenses/${licence}`, source: await readFile(new URL(licence, fontsRoot)) });
      }
    },
  };
}
