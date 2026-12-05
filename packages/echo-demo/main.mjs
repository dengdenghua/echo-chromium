// Sample Electron-style desktop app running on our Chromium 159 echo_shell.exe.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, ipcMain, dialog, Tray, protocol } from "../echo-sdk/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

await app.whenReady();
await protocol.registerAppRoot(path.join(__dirname, "ui"));

ipcMain.handle("system:info", async (_event, req) => ({
  hostname: os.hostname(),
  platform: os.platform(),
  arch: os.arch(),
  cpus: os.cpus().length,
  freeMemMB: Math.round(os.freemem() / 1048576),
  nodeVersion: process.version,
  echoReq: req,
}));

ipcMain.handle("dialog:open", async () => {
  return dialog.showOpenDialog(win, {
    title: "Select file in Echo Shell",
    properties: ["openFile", "multiSelections"],
  });
});

const win = new BrowserWindow({
  width: 960,
  height: 660,
  title: "Echo Desktop Demo",
  frame: true,
  backgroundColor: "#0f172a",
});

let tray = null;
try {
  tray = new Tray("", "Echo Desktop Demo");
  await tray.setContextMenu([
    { label: "Show Window", click: () => win.show() },
    { type: "separator" },
    { label: "Quit", click: () => app.quit() },
  ]);
  tray.on("click", () => win.focus());
} catch {
  tray = null;
}

await win.loadURL("app://app/index.html");

win.webContents.on("did-finish-load", () => {
  win.webContents.send("main:tick", {
    message: "Hello from Node.js Main Process over Mojo!",
    timestamp: new Date().toISOString(),
  });
});

app.on("window-all-closed", () => {
  Promise.resolve(tray?.destroy())
    .catch(() => {})
    .finally(() => app.quit());
});
