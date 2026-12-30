| Local distribution | Purpose | Upstream |
|---|---|---|
| three 0.187.0, WebGL ES module | Browser rendering | [three.js, MIT](https://github.com/mrdoob/three.js/tree/r187) |
| ws 8.23.0, Node server | WebSocket protocol, framing and close handling | [ws, MIT](https://github.com/websockets/ws) |

Each directory includes its upstream license. These files ship with the viewer so startup works offline without an npm install.

r187 ships unminified ES modules. The local file bundles its two upstream WebGL modules with the repository's rolldown CLI using `rolldown three.module.js -f esm --platform browser --minify -o three.module.min.js`. The exported `REVISION` is 187.

The local Barlow Condensed, DM Sans and IBM Plex Mono subsets in `fonts/` come from Fontsource. Each has its own OFL licence in that directory.
