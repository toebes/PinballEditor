import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { parseGameJson } from "../src/model.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const [gamePath = resolve(root, "public/red-baron.game.json")] = process.argv.slice(2);
const game = parseGameJson(await readFile(gamePath, "utf8"));
const editorHtml = await readFile(resolve(root, "index.html"), "utf8");
const template = editorHtml.match(/<template id="playfield-board-template">[\s\S]*?<\/template>/)?.[0];
if (!template) throw new Error("The editor is missing its playfield board template.");

const bundle = await build({
  root,
  configFile: false,
  publicDir: false,
  build: {
    write: false,
    lib: {
      entry: resolve(root, "src/simulator-player.js"),
      name: "PinballPlayer",
      formats: ["iife"],
    },
  },
});
const files = bundle[0].output;
const script = files.find((file) => file.type === "chunk" && file.isEntry)?.code;
const style = files.find((file) => file.fileName.endsWith(".css"))?.source;
if (!script || typeof style !== "string") throw new Error("The simulator bundle is incomplete.");
const localStyle = style.replace(/@import\s*(?:url\([^)]*\)|"[^"]*"|'[^']*')[^;]*;/gi, "");

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pinball simulator</title>
  <style>${localStyle.replace(/<\/style/gi, "<\\/style")}</style>
</head>
<body>
  <main id="simulator" class="simulator-view sim-player"></main>
  ${template}
  <script id="simulator-game" type="application/json">${JSON.stringify(game).replaceAll("<", "\\u003c")}</script>
  <script>${script.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>
`;
const output = resolve(root, "dist");
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "simulator.html"), html);
console.log("Standalone simulator saved to dist/simulator.html");
