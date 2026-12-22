import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = require("ffmpeg-static");
if (!source || !fs.existsSync(source)) {
  throw new Error("ffmpeg-static binary is missing");
}

const destDir = path.join(root, "src-tauri", "resources");
fs.mkdirSync(destDir, { recursive: true });
const dest = path.join(destDir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
fs.copyFileSync(source, dest);
if (process.platform !== "win32") fs.chmodSync(dest, 0o755);
