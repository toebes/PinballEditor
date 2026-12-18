import { cpSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../node_modules/blockly/media/", import.meta.url));
const destination = fileURLToPath(new URL("../public/media/", import.meta.url));
mkdirSync(destination, { recursive: true });
cpSync(source, destination, { recursive: true });
