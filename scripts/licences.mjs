// Which licences may Bossylights depend on? Bossylights is GPL-3.0-only (M26), so each must be compatible with GPL-3.0.
// Anything not listed fails, so LGPL, AGPL and GPL-2.0-only fail too.

const ALLOWED = new Set([
  "Apache-2.0", "MIT", "MIT-0", "ISC", "0BSD", "BSD-2-Clause", "BSD-3-Clause",
  "Zlib", "BSL-1.0", "Unicode-3.0", "Unicode-DFS-2016", "CC0-1.0", "Unlicense",
  "BlueOak-1.0.0", "CDLA-Permissive-2.0",
  "CC-BY-4.0", // data only (browser tables in the build tools)
  "MPL-2.0", // file-level copyleft: fine to depend on unchanged
  "GPL-3.0-only", "GPL-3.0-or-later", // the licence of Bossylights and its own crates (M26)
  "OFL-1.1", // fonts, shipped unchanged with their licence beside them (ui/src/kit/fonts)
]);
const ALLOWED_EXCEPTIONS = new Set(["LLVM-exception"]);

/** Is an SPDX expression like "(MIT OR Apache-2.0) AND Unicode-3.0" allowed? */
export function allowed(expression) {
  const tokens = expression.replaceAll("/", " OR ").match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const peek = () => tokens[at];

  const term = () => {
    if (peek() === "(") {
      at++;
      const inner = or();
      if (tokens[at++] !== ")") throw new Error(`unbalanced: ${expression}`);
      return inner;
    }
    let ok = ALLOWED.has(tokens[at++]);
    if (peek() === "WITH") {
      at++;
      ok = ok && ALLOWED_EXCEPTIONS.has(tokens[at++]);
    }
    return ok;
  };
  const and = () => {
    let ok = term();
    while (peek() === "AND") { at++; ok = term() && ok; }
    return ok;
  };
  const or = () => {
    let ok = and();
    while (peek() === "OR") { at++; ok = and() || ok; }
    return ok;
  };

  if (tokens.length === 0) return false;
  const ok = or();
  return ok && at === tokens.length;
}

/** The licence of a package that has none in its metadata, from the licence text in the package itself: read it before you add a version here. */
const FROM_TEXT = { "css-value 0.0.1": "MIT" }; // its Readme.md, "The MIT License"

/** The licence of an npm package: the one of its metadata, or the one of its text. */
export const npmLicence = (name, { version, license }) => license ?? FROM_TEXT[`${name} ${version}`] ?? "";

/** The licence texts a font file may carry, by the sentence that names them. */
const FONT_LICENCES = [["OFL-1.1", "SIL Open Font License, Version 1.1"]];

/**
 * The fonts of a folder that may not ship: `files` is each name with its text, null for a font.
 * A font `X.ttf` (or `.otf`, `.woff2`) needs `X.licence.txt` beside it, naming a licence that is allowed.
 */
export function fontFaults(files) {
  return Object.keys(files)
    .filter((name) => /\.(ttf|otf|woff2?)$/.test(name))
    .filter((font) => {
      const text = files[font.replace(/\.[^.]+$/, ".licence.txt")] ?? "";
      const licence = FONT_LICENCES.find(([, names]) => text.includes(names))?.[0] ?? "";
      return !allowed(licence);
    });
}

/** The lines that each file with parts from LedFx starts with (M26). */
const LEDFX_NOTICE = ["LedFx, https://github.com/LedFx/LedFx,", "Copyright (c) 2018 Austin Hodges and the LedFx contributors."];

/**
 * The FX scripts with no part from LedFx. The fork maps each effect of LedFx to its scripts
 * (`docs/rgb-matrix-algorithm-review.md`, "Pinned registration mapping"), and it gives no effect to these.
 * The scripts `shape*.js` are not from the fork: they are the shapes of this desk.
 */
const NOT_FROM_LEDFX = new Set([
  "audioaurora.js", "audiobasslaser.js", "audiobeatcolors.js", "audioblurz.js", "audiobuildup.js", "audiocellular.js",
  "audiochaser.js", "audiodjlight.js", "audiofireworks.js", "audioflowfield.js", "audiogravimeter.js", "audiohueshift.js",
  "audioreaction.js", "audioreactor.js", "audioshockwave.js", "audioshot.js", "audiosplittower.js", "audiotunnel.js", "audiovortex.js",
  "shapechase.js", "shapenoise.js", "shapeplasma.js", "shapepulse.js", "shaperainbow.js", "shapesparkle.js", "shapestrobe.js", "shapewave.js",
]);

/** The FX scripts that need the LedFx notice and do not start with it: `files` is each name with its text. */
export function ledFxFaults(files) {
  return Object.keys(files).filter((name) => {
    const lines = files[name].split("\n");
    return !NOT_FROM_LEDFX.has(name) && !LEDFX_NOTICE.every((notice, at) => lines[at]?.includes(notice));
  });
}
