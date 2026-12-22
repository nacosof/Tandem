import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ffmpegPkg = require("ffmpeg-static/package.json");
const release = ffmpegPkg["ffmpeg-static"]["binary-release-tag"];

const platform = targetPlatform();
const arch = targetArch();
const destDir = path.join(root, "src-tauri", "resources");
const dest = path.join(destDir, platform === "win32" ? "ffmpeg.exe" : "ffmpeg");

fs.mkdirSync(destDir, { recursive: true });

if (platform === process.platform && arch === process.arch) {
  const source = require("ffmpeg-static");
  if (!source || !fs.existsSync(source)) {
    throw new Error("ffmpeg-static binary is missing");
  }
  fs.copyFileSync(source, dest);
} else {
  await downloadFfmpeg(platform, arch, dest);
}

if (platform !== "win32") fs.chmodSync(dest, 0o755);

function targetPlatform() {
  const fromTauri = process.env.TAURI_ENV_PLATFORM;
  if (fromTauri === "windows") return "win32";
  if (fromTauri === "darwin" || fromTauri === "linux") return fromTauri;
  return process.platform;
}

function targetArch() {
  const fromTauri = process.env.TAURI_ENV_ARCH;
  if (fromTauri === "i686" || fromTauri === "x86") return "ia32";
  if (fromTauri === "x86_64") return "x64";
  if (fromTauri === "aarch64") return "arm64";
  if (fromTauri) return fromTauri;
  return process.arch;
}

async function downloadFfmpeg(nextPlatform, nextArch, destination) {
  const url = ffmpegUrl(nextPlatform, nextArch);
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`ffmpeg download failed: ${response.status} ${url}`);
  }
  await pipeline(Readable.fromWeb(response.body), createGunzip(), fs.createWriteStream(destination));
}

function ffmpegUrl(nextPlatform, nextArch) {
  // Windows 32-bit ffmpeg is published in ffmpeg-static release b6.0.
  if (nextPlatform === "win32" && nextArch === "ia32") {
    return "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/ffmpeg-win32-ia32.gz";
  }
  return `https://github.com/eugeneware/ffmpeg-static/releases/download/${release}/ffmpeg-${nextPlatform}-${nextArch}.gz`;
}
