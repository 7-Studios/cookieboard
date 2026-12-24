#!/usr/bin/env node
// Downloads the official Stockfish build that ships with the app into
// src-tauri/binaries (Tauri `externalBin`) and its license into
// src-tauri/binaries/stockfish-license (a bundle resource).
//
// The version and checksums live in src/data/stockfish.json. To move to a new
// Stockfish, update `version`, `tag`, `elo` and both `sha256` there; installed
// apps pick it up with their next update.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDir = join(repoRoot, "src-tauri", "binaries");
const licenseDir = join(outputDir, "stockfish-license");
const stampPath = join(outputDir, "stockfish.stamp");
const REPO = "official-stockfish/Stockfish";

const HOST_TRIPLES = {
  "win32:x64": "x86_64-pc-windows-msvc",
  "darwin:arm64": "aarch64-apple-darwin",
};

async function exists(path) {
  return fs.access(path).then(
    () => true,
    () => false,
  );
}

function extract(archive, destination) {
  // Git's GNU tar cannot read zip files; the bsdtar that ships with Windows can.
  const tar =
    process.platform === "win32"
      ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
      : "tar";
  execFileSync(tar, ["-xf", archive, "-C", destination], { stdio: "inherit" });
}

/** A new Stockfish is worth a look, but never a reason to fail a build. */
async function warnIfOutdated(tag) {
  try {
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: {
        "User-Agent": "cookieboard-build",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return;
    const latest = (await response.json()).tag_name;
    if (latest && latest !== tag) {
      const message = `Bundling Stockfish ${tag}, but ${latest} is out. Update src/data/stockfish.json.`;
      console.warn(process.env.GITHUB_ACTIONS ? `::warning::${message}` : message);
    }
  } catch {
    // Offline: the pinned version is still fine.
  }
}

async function main() {
  const { tag, assets } = JSON.parse(
    await fs.readFile(join(repoRoot, "src", "data", "stockfish.json"), "utf8"),
  );
  const triple =
    process.env.TAURI_ENV_TARGET_TRIPLE || HOST_TRIPLES[`${process.platform}:${process.arch}`];
  const asset = assets[triple];
  if (!asset) {
    // Linux builds have no externalBin (tauri.linux.conf.json).
    console.log(`No bundled Stockfish for ${triple ?? `${process.platform}:${process.arch}`}.`);
    return;
  }
  await warnIfOutdated(tag);

  const extension = triple.includes("windows") ? ".exe" : "";
  const output = join(outputDir, `stockfish-${triple}${extension}`);
  const stamp = `${triple} ${asset.sha256}`;
  if ((await exists(output)) && (await fs.readFile(stampPath, "utf8").catch(() => "")) === stamp) {
    console.log(`Using existing Stockfish ${tag} at ${output}.`);
    return;
  }

  const url = `https://github.com/${REPO}/releases/download/${tag}/${asset.file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to download ${url} (${response.status})`);
  const archive = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash("sha256").update(archive).digest("hex");
  if (sha256 !== asset.sha256) {
    throw new Error(`Unexpected checksum for ${asset.file}: ${sha256}`);
  }

  const tempDir = await fs.mkdtemp(join(tmpdir(), "cookieboard-stockfish-"));
  try {
    const archivePath = join(tempDir, asset.file);
    await fs.writeFile(archivePath, archive);
    extract(archivePath, tempDir);
    const extracted = join(tempDir, "stockfish");
    const binary = asset.file.replace(/\.(zip|tar\.gz)$/, extension);

    await fs.mkdir(licenseDir, { recursive: true });
    await fs.rm(stampPath, { force: true });
    await fs.copyFile(join(extracted, binary), output);
    await fs.chmod(output, 0o755);
    for (const name of ["Copying.txt", "AUTHORS"]) {
      await fs.copyFile(join(extracted, name), join(licenseDir, name));
    }
    await fs.writeFile(
      join(licenseDir, "SOURCE.txt"),
      `Stockfish (${tag}) is distributed under the GNU General Public License v3 (Copying.txt).\n` +
        `This is the unmodified official build. Source code:\n` +
        `https://github.com/${REPO}/tree/${tag}\n`,
    );
    await fs.writeFile(stampPath, stamp);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
  console.log(`Prepared Stockfish ${tag} at ${output}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
