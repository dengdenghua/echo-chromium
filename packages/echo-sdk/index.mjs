// Echo Runtime — Electron-compatible Node.js SDK powered by our native
// Chromium 159 //content + Views + Mojo executable (echo_shell / echo_shell.exe).
import net from "node:net";
import os from "node:os";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const IS_WIN = process.platform === "win32";

export const DEFAULT_ECHO_EXE =
  process.env.ECHO_SHELL_EXE ||
  path.join(
    ROOT_DIR,
    "src",
    "out",
    "Lean",
    IS_WIN ? "echo_shell.exe" : "echo_shell",
  );

export function defaultPipeName() {
  if (process.env.ECHO_SHELL_PIPE_NAME) {
    return process.env.ECHO_SHELL_PIPE_NAME;
  }
  const suffix = `echo-shell-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  if (IS_WIN) {
    return `\\\\.\\pipe\\${suffix}`;
  }
  const baseDir = process.env.XDG_RUNTIME_DIR || os.tmpdir();
  return path.join(baseDir, `${suffix}.sock`);
}

class EchoRuntimeClient extends EventEmitter {
  constructor() {
    super();
    this.socket = null;
    this.child = null;
    this.pipeName = null;
    this.nextReqId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.readyPromise = null;
    this.closed = false;
    this.windows = new Map();
    this.trays = new Map();
    this.ipcHandlers = new Map();
    this.ipcListeners = new Map();
  }

  async ensureStarted({
    exePath = DEFAULT_ECHO_EXE,
    pipeName = defaultPipeName(),
    userDataDir = process.env.ECHO_USER_DATA_DIR || "",
    appRoot = "",
    allowDevOrigin = process.env.ECHO_ALLOW_DEV_ORIGIN || "",
    launchTimeoutMs = 20000,
  } = {}) {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this._start({
      exePath,
      pipeName,
      userDataDir,
      appRoot,
      allowDevOrigin,
      launchTimeoutMs,
    });
    return this.readyPromise;
  }

  async _start({
    exePath,
    pipeName,
    userDataDir,
    appRoot,
    allowDevOrigin,
    launchTimeoutMs,
  }) {
    this.pipeName = pipeName;
    if (!fs.existsSync(exePath)) {
      throw new Error(`echo_shell binary not found at: ${exePath}`);
    }

    const args = [`--echo-pipe=${pipeName}`];
    if (userDataDir) args.push(`--user-data-dir=${userDataDir}`);
    if (appRoot) args.push(`--app-root=${appRoot}`);
    if (allowDevOrigin) args.push(`--allow-dev-origin=${allowDevOrigin}`);

    const useCmdShim = IS_WIN && /\.(cmd|bat)$/i.test(exePath);
    const spawnCmd = useCmdShim ? process.env.ComSpec || "cmd.exe" : exePath;
    const spawnArgs = useCmdShim ? ["/c", exePath, ...args] : args;

    this.child = spawn(spawnCmd, spawnArgs, {
      stdio: "ignore",
      windowsHide: false,
      env: { ...process.env, ECHO_SHELL_PIPE_NAME: pipeName },
    });
    this.child.on("exit", (code) => {
      this._failAll("echo_shell exited");
      this.emit("exit", code ?? 0);
    });

    const deadline = Date.now() + launchTimeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        this.socket = await this._connectOnce(pipeName, 800);
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    if (!this.socket) {
      throw new Error(
        `Timed out connecting to echo_shell pipe ${pipeName}: ${lastErr?.message || "no response"}`,
      );
    }

    this.socket.setEncoding("utf8");
    this.socket.on("data", (chunk) => this._onData(chunk));
    this.socket.on("close", () => this._failAll("echo_shell pipe closed"));
    this.socket.on("error", (err) =>
      this._failAll(`echo_shell pipe error: ${err.message}`),
    );
    return this;
  }

  _connectOnce(pipeName, timeoutMs) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(pipeName);
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error("connect timeout"));
      }, timeoutMs);
      sock.once("connect", () => {
        clearTimeout(timer);
        resolve(sock);
      });
      sock.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  _failAll(reason) {
    this.closed = true;
    for (const [, entry] of this.pending) {
      entry.reject(new Error(reason));
    }
    this.pending.clear();
  }

  _onData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (typeof msg.reqId === "number") {
        const entry = this.pending.get(msg.reqId);
        if (!entry) continue;
        this.pending.delete(msg.reqId);
        if (msg.error) entry.reject(new Error(msg.error));
        else entry.resolve(msg.result);
        continue;
      }
      if (msg.event) {
        this._dispatchEvent(msg);
      }
    }
  }

  async _dispatchEvent(msg) {
    if (msg.event === "window.event") {
      const win = this.windows.get(msg.windowId);
      if (win) {
        if (msg.name === "did-finish-load") {
          win.webContents.emit("did-finish-load", msg.payload);
        } else if (msg.name === "page-title-updated") {
          win.emit("page-title-updated", msg.payload?.title);
        } else if (msg.name === "closed") {
          this.windows.delete(msg.windowId);
          win.emit("closed");
        } else if (msg.name === "bounds-changed") {
          win.emit("resize", msg.payload);
        }
      }
      return;
    }

    if (msg.event === "app.windowAllClosed") {
      app.emit("window-all-closed");
      return;
    }

    if (msg.event === "tray.click") {
      const tray = this.trays.get(msg.trayId);
      if (tray) tray.emit("click");
      return;
    }

    if (msg.event === "tray.menuClick") {
      const tray = this.trays.get(msg.trayId);
      if (tray) tray._onMenuClick(msg.itemId);
      return;
    }

    if (msg.event === "ipc.invoke") {
      const handler = this.ipcHandlers.get(msg.channel);
      const win = this.windows.get(msg.windowId) || null;
      let args = [];
      try {
        args = JSON.parse(msg.argsJson || "[]");
      } catch {}
      if (!Array.isArray(args)) args = [args];

      if (!handler) {
        this.call("ipc.reply", {
          invokeId: msg.invokeId,
          ok: false,
          error: `No handler registered for '${msg.channel}'`,
        }).catch(() => {});
        return;
      }
      try {
        const res = await handler(
          { sender: win?.webContents || null, windowId: msg.windowId },
          ...args,
        );
        await this.call("ipc.reply", {
          invokeId: msg.invokeId,
          ok: true,
          resultJson: JSON.stringify(res === undefined ? null : res),
        });
      } catch (err) {
        await this.call("ipc.reply", {
          invokeId: msg.invokeId,
          ok: false,
          error: err?.message || String(err),
        });
      }
      return;
    }

    if (msg.event === "ipc.send") {
      const set = this.ipcListeners.get(msg.channel);
      if (!set || set.size === 0) return;
      const win = this.windows.get(msg.windowId) || null;
      let args = [];
      try {
        args = JSON.parse(msg.argsJson || "[]");
      } catch {}
      if (!Array.isArray(args)) args = [args];
      for (const fn of Array.from(set)) {
        try {
          fn({ sender: win?.webContents || null, windowId: msg.windowId }, ...args);
        } catch (err) {
          console.error(err);
        }
      }
    }
  }

  call(method, params = {}) {
    if (this.closed || !this.socket) {
      return Promise.reject(new Error("echo_shell runtime is not connected"));
    }
    const reqId = this.nextReqId++;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject });
      this.socket.write(`${JSON.stringify({ reqId, method, params })}\n`);
    });
  }

  async quit() {
    if (!this.closed && this.socket) {
      try {
        await this.call("app.quit", {});
      } catch {}
      this.socket.end();
      this.socket.destroy();
    }
    if (this.child && !this.child.killed) {
      setTimeout(() => {
        try {
          this.child.kill();
        } catch {}
      }, 1500).unref();
    }
  }
}

const runtime = new EchoRuntimeClient();

class EchoApp extends EventEmitter {
  async whenReady(options = {}) {
    await runtime.ensureStarted(options);
    return this;
  }

  async getVersion() {
    await runtime.ensureStarted();
    return runtime.call("app.getVersion");
  }

  async setQuitOnAllWindowsClosed(value) {
    await runtime.ensureStarted();
    return runtime.call("app.setQuitOnAllWindowsClosed", { value: Boolean(value) });
  }

  async quit() {
    await runtime.quit();
  }
}

export const app = new EchoApp();

export const protocol = {
  async registerAppRoot(dirPath) {
    await runtime.ensureStarted();
    return runtime.call("protocol.setAppRoot", { path: path.resolve(dirPath) });
  },
};

export const ipcMain = {
  handle(channel, listener) {
    runtime.ipcHandlers.set(String(channel), listener);
  },
  removeHandler(channel) {
    runtime.ipcHandlers.delete(String(channel));
  },
  on(channel, listener) {
    const key = String(channel);
    let set = runtime.ipcListeners.get(key);
    if (!set) {
      set = new Set();
      runtime.ipcListeners.set(key, set);
    }
    set.add(listener);
  },
  off(channel, listener) {
    runtime.ipcListeners.get(String(channel))?.delete(listener);
  },
};

export class BrowserWindow extends EventEmitter {
  constructor(options = {}) {
    super();
    this.id = null;
    this._options = options;
    this.webContents = new EventEmitter();
    this.webContents.send = async (channel, ...args) => {
      const id = await this._ensureId();
      return runtime.call("window.send", {
        windowId: id,
        channel: String(channel),
        argsJson: JSON.stringify(args),
      });
    };
    this.webContents.executeJavaScript = async (code) => {
      const id = await this._ensureId();
      return runtime.call("window.executeJavaScript", {
        windowId: id,
        code: String(code),
      });
    };
    this._createPromise = this._init();
  }

  async _init() {
    await runtime.ensureStarted();
    const res = await runtime.call("window.create", this._options);
    this.id = res.id;
    runtime.windows.set(this.id, this);
    return this.id;
  }

  async _ensureId() {
    if (this.id !== null) return this.id;
    return this._createPromise;
  }

  async loadURL(url) {
    const id = await this._ensureId();
    return runtime.call("window.loadURL", { windowId: id, url: String(url) });
  }

  async loadFile(filePath) {
    const id = await this._ensureId();
    return runtime.call("window.loadFile", {
      windowId: id,
      path: path.resolve(filePath),
    });
  }

  async setTitle(title) {
    const id = await this._ensureId();
    return runtime.call("window.setTitle", {
      windowId: id,
      title: String(title),
    });
  }

  async setBounds(bounds) {
    const id = await this._ensureId();
    return runtime.call("window.setBounds", { windowId: id, ...bounds });
  }

  async getBounds() {
    const id = await this._ensureId();
    return runtime.call("window.getBounds", { windowId: id });
  }

  async show() {
    const id = await this._ensureId();
    return runtime.call("window.show", { windowId: id });
  }

  async hide() {
    const id = await this._ensureId();
    return runtime.call("window.hide", { windowId: id });
  }

  async focus() {
    const id = await this._ensureId();
    return runtime.call("window.focus", { windowId: id });
  }

  async minimize() {
    const id = await this._ensureId();
    return runtime.call("window.minimize", { windowId: id });
  }

  async maximize() {
    const id = await this._ensureId();
    return runtime.call("window.maximize", { windowId: id });
  }

  async restore() {
    const id = await this._ensureId();
    return runtime.call("window.restore", { windowId: id });
  }

  async setAlwaysOnTop(flag) {
    const id = await this._ensureId();
    return runtime.call("window.setAlwaysOnTop", {
      windowId: id,
      flag: Boolean(flag),
    });
  }

  async close() {
    const id = await this._ensureId();
    try {
      return await runtime.call("window.close", { windowId: id });
    } catch (err) {
      if (runtime.closed) return true;
      throw err;
    }
  }
}

export class Tray extends EventEmitter {
  constructor(iconPath = "", tooltip = "Echo App") {
    super();
    this.id = null;
    this._menuCallbacks = new Map();
    this._initPromise = this._init(iconPath, tooltip);
  }

  async _init(iconPath, tooltip) {
    await runtime.ensureStarted();
    const res = await runtime.call("tray.create", { iconPath, tooltip });
    this.id = res.id;
    runtime.trays.set(this.id, this);
    return this.id;
  }

  async _ensureId() {
    if (this.id !== null) return this.id;
    return this._initPromise;
  }

  async setToolTip(tooltip) {
    const id = await this._ensureId();
    return runtime.call("tray.setTooltip", {
      trayId: id,
      tooltip: String(tooltip),
    });
  }

  async setContextMenu(template = []) {
    const id = await this._ensureId();
    this._menuCallbacks.clear();
    const items = template.map((entry, idx) => {
      if (entry.type === "separator") return { type: "separator" };
      const itemId = entry.id || `item_${idx}`;
      if (typeof entry.click === "function") {
        this._menuCallbacks.set(itemId, entry.click);
      }
      return {
        id: itemId,
        label: entry.label || "",
        enabled: entry.enabled !== false,
        checked: Boolean(entry.checked),
      };
    });
    return runtime.call("tray.setMenu", { trayId: id, items });
  }

  _onMenuClick(itemId) {
    const cb = this._menuCallbacks.get(itemId);
    if (cb) cb();
  }

  async destroy() {
    const id = await this._ensureId();
    runtime.trays.delete(id);
    return runtime.call("tray.destroy", { trayId: id });
  }
}

export const dialog = {
  async showOpenDialog(winOrOptions, maybeOptions) {
    await runtime.ensureStarted();
    const opts =
      winOrOptions instanceof BrowserWindow
        ? { ...(maybeOptions || {}), windowId: await winOrOptions._ensureId() }
        : winOrOptions || {};
    return runtime.call("dialog.showOpenDialog", opts);
  },
  async showSaveDialog(winOrOptions, maybeOptions) {
    await runtime.ensureStarted();
    const opts =
      winOrOptions instanceof BrowserWindow
        ? { ...(maybeOptions || {}), windowId: await winOrOptions._ensureId() }
        : winOrOptions || {};
    return runtime.call("dialog.showSaveDialog", opts);
  },
  async showMessageBox(winOrOptions, maybeOptions) {
    await runtime.ensureStarted();
    const opts =
      winOrOptions instanceof BrowserWindow
        ? { ...(maybeOptions || {}), windowId: await winOrOptions._ensureId() }
        : winOrOptions || {};
    return runtime.call("dialog.showMessageBox", opts);
  },
};
