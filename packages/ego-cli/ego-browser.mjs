#!/usr/bin/env node
// Unified CLI bridging our native Chromium 159 //chrome/browser/ego host with
// the MIT-licensed citrolabs/ego-browser v2 SDK and Agent Skill.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  connectEgoPipe,
  DEFAULT_CHROME_EXE,
  DEFAULT_PIPE_NAME,
  DEFAULT_USER_DATA_DIR,
} from "./ego-pipe-host.mjs";
import { importChromeProfile } from "./import-chrome.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const EGO_PKG_DIR = process.env.EGO_SDK_DIR || path.join(ROOT_DIR, "vendor", "ego-lite", "package", "ego-browser");
const SDK_BUNDLE = path.join(EGO_PKG_DIR, "dist", "out", "index.js");
const RENDERED_SKILL = path.join(
  EGO_PKG_DIR,
  "dist",
  "out",
  "ego-browser",
  process.platform === "win32" ? "SKILL.windows.md" : "SKILL.md",
);
const RAW_SKILL = path.join(EGO_PKG_DIR, "skill-body", "SKILL.md");

function printUsage() {
  console.log(`ego-browser (Native Chromium 159 Lean Host)

Usage:
  ego-browser skill                         Print the ego-browser usage guide
  ego-browser nodejs <<'JS' ... JS          Run JS automation against native Chromium 159
  ego-browser status                        Inspect live native pipe, profiles, and TaskSpaces
  ego-browser import-chrome [--profile P]   Import Chrome bookmarks/extensions/storage
  ego-browser --help                        Show this help
`);
}

async function cmdSkill() {
  const file = fs.existsSync(RENDERED_SKILL) ? RENDERED_SKILL : RAW_SKILL;
  if (!fs.existsSync(file)) {
    console.error(`Skill guide not found. Run npm run build in ${EGO_PKG_DIR}`);
    process.exit(1);
  }
  process.stdout.write(fs.readFileSync(file, "utf8"));
  if (!fs.readFileSync(file, "utf8").includes("[ego-browser:skill] end of guide")) {
    process.stdout.write("\n[ego-browser:skill] end of guide\n");
  }
}

async function cmdStatus(args) {
  const autoLaunch = args.includes("--launch");
  const client = await connectEgoPipe({ autoLaunch });
  try {
    const version = await client.ego.getBrowserVersion();
    const profiles = await client.ego.listProfiles();
    const spaces = await client.ego.listTaskSpaces();
    console.log(
      JSON.stringify(
        {
          pipe: DEFAULT_PIPE_NAME,
          chromeExe: DEFAULT_CHROME_EXE,
          userDataDir: DEFAULT_USER_DATA_DIR,
          version,
          profiles: profiles.profiles,
          taskSpaces: spaces.taskSpaces,
        },
        null,
        2,
      ),
    );
  } finally {
    client.close();
  }
}

async function cmdNodejs(restArgs) {
  if (!fs.existsSync(SDK_BUNDLE)) {
    process.stderr.write(
      `[ERROR] MIT ego-browser SDK bundle missing: ${SDK_BUNDLE}\nRun: cd "${EGO_PKG_DIR}" && npm ci && npm run build\n`,
    );
    process.exit(1);
  }

  let runOptions = { argv: restArgs };
  if (restArgs[0] === "-e" || restArgs[0] === "--eval") {
    if (typeof restArgs[1] !== "string") {
      process.stderr.write("Usage: ego-browser nodejs -e \"<code>\"\n");
      process.exit(2);
    }
    runOptions = { argv: [], stdinText: restArgs[1] };
  } else if (
    restArgs.length === 1 &&
    !restArgs[0].startsWith("-") &&
    fs.existsSync(restArgs[0])
  ) {
    runOptions = { argv: [], stdinText: fs.readFileSync(restArgs[0], "utf8") };
  }

  const client = await connectEgoPipe({ autoLaunch: true });
  globalThis.ego = client.ego;

  // Importing SDK_BUNDLE automatically invokes installEgoSdk() on globalThis.
  const sdk = await import(pathToFileURL(SDK_BUNDLE).href);

  let exitCode = 0;
  try {
    exitCode = await sdk.runMain(runOptions);
  } finally {
    if (typeof sdk.disposeEgoSdk === "function") {
      await sdk.disposeEgoSdk(globalThis);
    }
    client.close();
  }
  process.exit(exitCode || 0);
}

function cmdImportChrome(args) {
  let profileName = "Default";
  let sourceUserData;
  let destUserData;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--profile" && args[i + 1]) {
      profileName = args[++i];
    } else if (args[i] === "--source" && args[i + 1]) {
      sourceUserData = args[++i];
    } else if (args[i] === "--dest" && args[i + 1]) {
      destUserData = args[++i];
    }
  }
  const report = importChromeProfile({
    profileName,
    ...(sourceUserData ? { sourceUserData } : {}),
    ...(destUserData ? { destUserData } : {}),
  });
  console.log(JSON.stringify(report, null, 2));
}

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === "-h" || cmd === "--help") {
  printUsage();
  process.exit(0);
}

try {
  if (cmd === "skill") {
    await cmdSkill();
  } else if (cmd === "status") {
    await cmdStatus(rest);
  } else if (cmd === "nodejs") {
    await cmdNodejs(rest);
  } else if (cmd === "import-chrome") {
    cmdImportChrome(rest);
  } else {
    console.error(`Unknown subcommand: ${cmd}`);
    printUsage();
    process.exit(2);
  }
} catch (err) {
  process.stderr.write(`${err?.stack || err?.message || String(err)}\n`);
  process.exit(1);
}
