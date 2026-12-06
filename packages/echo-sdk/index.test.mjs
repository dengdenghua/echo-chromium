import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

test("echo-sdk exercises app, BrowserWindow, ipcMain, dialog, Tray, protocol, and --allow-dev-origin over IPC", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "echo-sdk-test-"));
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const isWin = process.platform === "win32";
  const pipeName = isWin
    ? `\\\\.\\pipe\\echo-sdk-test-${process.pid}-${crypto.randomBytes(4).toString("hex")}`
    : path.join(tmpDir, "echo-shell.sock");

  const recordedLog = path.join(tmpDir, "mock-shell-log.json");
  const mockWorkerPath = path.join(tmpDir, "mock-echo-shell.mjs");
  const mockWorkerSource = `
import net from "node:net";
import fs from "node:fs";

const args = process.argv.slice(2);
const pipeArg = args.find((a) => a.startsWith("--echo-pipe="));
const pipePath = pipeArg ? pipeArg.slice("--echo-pipe=".length) : process.env.ECHO_SHELL_PIPE_NAME;
fs.writeFileSync(${JSON.stringify(recordedLog)}, JSON.stringify({ argv: args }), "utf8");

let activeSock = null;
const server = net.createServer((sock) => {
  activeSock = sock;
  sock.setEncoding("utf8");
  let buf = "";
  sock.on("data", (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf("\\n")) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const req = JSON.parse(line);
      const reply = (result) => sock.write(JSON.stringify({ reqId: req.reqId, result }) + "\\n");

      if (req.method === "app.getVersion") {
        reply({ echoShell: "0.1.0", chromium: "159.0.8154.13" });
      } else if (req.method === "protocol.setAppRoot") {
        reply({ ok: true, path: req.params.path });
      } else if (req.method === "window.create") {
        reply({ id: 7 });
      } else if (req.method === "window.loadURL") {
        reply({ ok: true });
        sock.write(JSON.stringify({ event: "window.event", windowId: 7, name: "page-title-updated", payload: { title: "Demo Title" } }) + "\\n");
        sock.write(JSON.stringify({ event: "window.event", windowId: 7, name: "did-finish-load", payload: { url: req.params.url } }) + "\\n");
        sock.write(JSON.stringify({ event: "window.event", windowId: 7, name: "bounds-changed", payload: { width: 800, height: 600 } }) + "\\n");
        sock.write(JSON.stringify({ event: "ipc.invoke", windowId: 7, invokeId: 101, channel: "echo:ping", argsJson: JSON.stringify([{ n: 42 }]) }) + "\\n");
        sock.write(JSON.stringify({ event: "ipc.send", windowId: 7, channel: "echo:notify", argsJson: JSON.stringify(["hello"]) }) + "\\n");
      } else if (req.method === "ipc.reply") {
        reply({ ok: true });
        sock.write(JSON.stringify({ event: "ipc.reply.ack", invokeId: req.params.invokeId, ok: req.params.ok, resultJson: req.params.resultJson }) + "\\n");
      } else if (req.method === "window.send") {
        reply({ sent: true });
      } else if (req.method === "dialog.showOpenDialog") {
        reply({ canceled: false, filePaths: ["/tmp/demo.txt"] });
      } else if (req.method === "tray.create") {
        reply({ id: 3 });
      } else if (req.method === "tray.setMenu") {
        reply({ ok: true });
        sock.write(JSON.stringify({ event: "tray.menuClick", trayId: 3, itemId: "show_item" }) + "\\n");
      } else if (req.method === "tray.destroy" || req.method === "window.close") {
        reply({ ok: true });
        if (req.method === "window.close") {
          sock.write(JSON.stringify({ event: "window.event", windowId: 7, name: "closed" }) + "\\n");
          sock.write(JSON.stringify({ event: "app.windowAllClosed" }) + "\\n");
        }
      } else if (req.method === "app.quit") {
        reply({ ok: true });
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 50);
      } else {
        reply({ ok: true });
      }
    }
  });
});

server.listen(pipePath);
`;
  fs.writeFileSync(mockWorkerPath, mockWorkerSource, "utf8");

  let launcherPath = mockWorkerPath;
  if (isWin) {
    launcherPath = path.join(tmpDir, "mock-echo-shell.cmd");
    fs.writeFileSync(
      launcherPath,
      `@echo off\r\n"${process.execPath}" "${mockWorkerPath}" %*\r\n`,
      "utf8",
    );
  } else {
    fs.writeFileSync(
      mockWorkerPath,
      `#!${process.execPath}\n${mockWorkerSource}`,
      "utf8",
    );
    fs.chmodSync(mockWorkerPath, 0o755);
  }

  const sdk = await import("./index.mjs");
  const { app, BrowserWindow, ipcMain, Tray, dialog, protocol } = sdk;

  await app.whenReady({
    exePath: launcherPath,
    pipeName,
    appRoot: tmpDir,
    allowDevOrigin: "http://127.0.0.1:5173",
  });

  const launchRecord = JSON.parse(fs.readFileSync(recordedLog, "utf8"));
  assert.ok(launchRecord.argv.includes(`--echo-pipe=${pipeName}`));
  assert.ok(launchRecord.argv.includes("--allow-dev-origin=http://127.0.0.1:5173"));

  const ver = await app.getVersion();
  assert.equal(ver.echoShell, "0.1.0");

  const protoRes = await protocol.registerAppRoot(tmpDir);
  assert.equal(protoRes.ok, true);

  let invokedPayload = null;
  ipcMain.handle("echo:ping", async (_evt, data) => {
    invokedPayload = data;
    return { pong: data.n + 1 };
  });

  const notifications = [];
  ipcMain.on("echo:notify", (_evt, text) => notifications.push(text));

  const win = new BrowserWindow({ width: 800, height: 600, title: "Test" });
  const events = [];
  win.on("page-title-updated", (title) => events.push(["title", title]));
  win.webContents.on("did-finish-load", (payload) => events.push(["load", payload.url]));
  win.on("resize", (bounds) => events.push(["resize", bounds.width]));

  const closedPromise = new Promise((resolve) => win.on("closed", resolve));
  const allClosedPromise = new Promise((resolve) => app.on("window-all-closed", resolve));

  await win.loadURL("app://app/index.html");
  await new Promise((r) => setTimeout(r, 150));

  assert.deepEqual(invokedPayload, { n: 42 });
  assert.deepEqual(notifications, ["hello"]);
  assert.ok(events.some((e) => e[0] === "title" && e[1] === "Demo Title"));
  assert.ok(events.some((e) => e[0] === "load" && e[1] === "app://app/index.html"));
  assert.ok(events.some((e) => e[0] === "resize" && e[1] === 800));

  const openRes = await dialog.showOpenDialog(win, { title: "Open" });
  assert.deepEqual(openRes.filePaths, ["/tmp/demo.txt"]);

  let trayClicked = false;
  const tray = new Tray("", "Echo Tray");
  await tray.setContextMenu([
    { id: "show_item", label: "Show", click: () => { trayClicked = true; } },
  ]);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(trayClicked, true);
  await tray.destroy();

  await win.close();
  await closedPromise;
  await allClosedPromise;
  await app.quit();
});
