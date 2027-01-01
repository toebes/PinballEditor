import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { parseGameJson } from "../src/model.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const options = process.argv.slice(2);
const playOnly = options.includes("--play-only");
const [gamePath = resolve(root, "public/red-baron.game.json")] = options.filter((arg) => arg !== "--play-only");
const game = parseGameJson(await readFile(gamePath, "utf8"));
const editorHtml = await readFile(resolve(root, "index.html"), "utf8");
const template = editorHtml.match(/<template id="playfield-board-template">[\s\S]*?<\/template>/)?.[0];
if (!template) throw new Error("The editor is missing its playfield board template.");

async function embedBlocklyMedia() {
  const media = new Map(await Promise.all([
    ["sprites.png", "image/png"],
    ["foldout-icon.svg", "image/svg+xml"],
    ["delete-icon.svg", "image/svg+xml"],
    ["resize-handle.svg", "image/svg+xml"],
    ["handdelete.cur", "image/x-icon"],
    ["handclosed.cur", "image/x-icon"],
  ].map(async ([file, type]) => {
    const content = await readFile(resolve(root, "node_modules/blockly/media", file));
    return [file, `data:${type};base64,${content.toString("base64")}`];
  })));
  return {
    name: "embed-blockly-media",
    transform(source, id) {
      if (!id.endsWith("/blockly/blockly_compressed.js")) return;
      return source
        .replace(/[\w$.]+\.pathToMedia\+SPRITE[\w$]*\.url/g, JSON.stringify(media.get("sprites.png")))
        .replace(/\${[\w$.]+\.pathToMedia\}([\w.-]+\.svg)/g, (match, file) => media.get(file) ?? match)
        .replace(/<<<PATH>>>\/([\w.-]+\.cur)/g, (match, file) => media.get(file) ?? match);
    },
  };
}

const bundle = await build({
  root,
  configFile: false,
  publicDir: false,
  plugins: playOnly ? [] : [await embedBlocklyMedia()],
  build: {
    write: false,
    lib: {
      entry: resolve(root, playOnly ? "src/simulator-player.js" : "src/main.js"),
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
const gameJson = JSON.stringify(game).replaceAll("<", "\\u003c");
const draftKey = "pinball-standalone:" + createHash("sha256").update(gameJson).digest("hex");
const inlineStyle = `<style>${localStyle.replace(/<\/style/gi, "<\\/style")}</style>`;
const inlineScripts = `<script id="simulator-game" type="application/json" data-draft-key="${draftKey}">${gameJson}</script>
  <script>${script.replace(/<\/script/gi, "<\\/script")}</script>`;

const html = playOnly ? `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Pinball simulator</title>
  ${inlineStyle}
</head>
<body>
  <main id="simulator" class="simulator-view sim-player"></main>
  ${template}
  ${inlineScripts}
</body>
</html>
` : editorHtml
  .replace(/^[ \t]*<script type="module" src="\/src\/main\.js"><\/script>\r?\n/m, "")
  .replace("</head>", () => `${inlineStyle}\n  </head>`)
  .replace("</body>", () => `${inlineScripts}\n  </body>`);
const output = resolve(root, "dist");
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "simulator.html"), html);
console.log("Standalone simulator saved to dist/simulator.html");
