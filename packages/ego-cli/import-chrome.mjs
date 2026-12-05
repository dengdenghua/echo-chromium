// Imports Chrome bookmarks, preferences, and installed extensions metadata
// from the user's local Google Chrome profile into our ChromiumAI-Ego profile.
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_USER_DATA_DIR } from "./ego-pipe-host.mjs";

const DEFAULT_CHROME_USER_DATA = path.join(
  process.env.LOCALAPPDATA || "",
  "Google",
  "Chrome",
  "User Data",
);

function copyIfExists(src, dst) {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.cpSync(src, dst, { recursive: true, force: true });
  } else {
    fs.copyFileSync(src, dst);
  }
  return true;
}

export function importChromeProfile({
  sourceUserData = DEFAULT_CHROME_USER_DATA,
  destUserData = DEFAULT_USER_DATA_DIR,
  profileName = "Default",
} = {}) {
  const srcProfile = path.join(sourceUserData, profileName);
  const dstProfile = path.join(destUserData, profileName);
  if (!fs.existsSync(srcProfile)) {
    throw new Error(`Source Chrome profile not found: ${srcProfile}`);
  }
  fs.mkdirSync(dstProfile, { recursive: true });

  const items = [
    "Bookmarks",
    "Bookmarks.bak",
    "Favicons",
    "History",
    "Top Sites",
    "Preferences",
    "Extensions",
    "Local Extension Settings",
    "Sync Extension Settings",
    "IndexedDB",
    "Local Storage",
  ];

  const copied = [];
  const skipped = [];
  for (const item of items) {
    try {
      const ok = copyIfExists(
        path.join(srcProfile, item),
        path.join(dstProfile, item),
      );
      if (ok) copied.push(item);
      else skipped.push(item);
    } catch (err) {
      skipped.push(`${item} (locked: ${err.code || err.message})`);
    }
  }

  return {
    sourceProfile: srcProfile,
    destProfile: dstProfile,
    copied,
    skipped,
    cookieNote:
      "Windows Chrome 127+ encrypts Cookies/Login Data with App-Bound Encryption bound to Chrome's elevation_service. Sign in once in ChromiumAI-Ego to persist local cookies inside this profile.",
  };
}
