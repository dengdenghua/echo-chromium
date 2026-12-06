// Verify integrity of all layered Chromium patches without needing a 30GB checkout.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PATCHES_DIR = path.join(ROOT_DIR, "patches");

function verifyUnifiedDiffHunks(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const errors = [];
  let fileCount = 0;
  let hunkCount = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("diff --git ")) {
      fileCount += 1;
      i += 1;
      continue;
    }
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m) {
      hunkCount += 1;
      const expectedOld = m[2] !== undefined ? Number(m[2]) : 1;
      const expectedNew = m[4] !== undefined ? Number(m[4]) : 1;
      let actualOld = 0;
      let actualNew = 0;
      i += 1;
      while (i < lines.length) {
        const l = lines[i];
        if (
          l.startsWith("diff --git ") ||
          l.startsWith("@@ ") ||
          (i === lines.length - 1 && l === "")
        ) {
          break;
        }
        if (l.startsWith("\\ No newline at end of file")) {
          i += 1;
          continue;
        }
        if (l.startsWith("+")) {
          actualNew += 1;
        } else if (l.startsWith("-")) {
          actualOld += 1;
        } else if (l.startsWith(" ") || l === "") {
          actualOld += 1;
          actualNew += 1;
        } else {
          errors.push(`Unexpected hunk line at ${filePath}:${i + 1}: ${l}`);
          break;
        }
        i += 1;
      }
      if (actualOld !== expectedOld || actualNew !== expectedNew) {
        errors.push(
          `Hunk mismatch in ${path.basename(filePath)} (${line}): expected -${expectedOld}/+${expectedNew}, got -${actualOld}/+${actualNew}`,
        );
      }
      continue;
    }
    i += 1;
  }

  if (fileCount === 0 || hunkCount === 0) {
    errors.push(`No diff files/hunks found in ${path.basename(filePath)}`);
  }

  const stat = spawnSync("git", ["apply", "--stat", filePath], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  if (stat.status !== 0) {
    errors.push(
      `git apply --stat failed for ${path.basename(filePath)}: ${stat.stderr || stat.stdout}`,
    );
  }

  return { fileCount, hunkCount, errors };
}

const patchFiles = fs
  .readdirSync(PATCHES_DIR)
  .filter((name) => name.endsWith(".patch"))
  .sort()
  .map((name) => path.join(PATCHES_DIR, name));

if (patchFiles.length === 0) {
  console.error("No .patch files found in patches/");
  process.exit(1);
}

let hasError = false;
for (const patchFile of patchFiles) {
  const { fileCount, hunkCount, errors } = verifyUnifiedDiffHunks(patchFile);
  if (errors.length > 0) {
    hasError = true;
    console.error(`[FAIL] ${path.basename(patchFile)} (${fileCount} files, ${hunkCount} hunks)`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
  } else {
    console.log(`[PASS] ${path.basename(patchFile)} (${fileCount} files, ${hunkCount} hunks)`);
  }
}

process.exit(hasError ? 1 : 0);
