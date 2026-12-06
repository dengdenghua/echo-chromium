// Native IPC bridge (Windows Named Pipe / POSIX Unix Socket) to Chromium 159 //chrome/browser/ego.
import net from "node:net";
import os from "node:os";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const IS_WIN = process.platform === "win32";

export const DEFAULT_PIPE_NAME =
  process.env.EGO_BROWSER_PIPE_NAME ||
  (IS_WIN
    ? "\\\\.\\pipe\\ego-browser-ipc"
    : path.join(
        process.env.XDG_RUNTIME_DIR || os.tmpdir(),
        "ego-browser-ipc.sock",
      ));

export const DEFAULT_CHROME_EXE =
  process.env.EGO_CHROME_EXE ||
  path.join(ROOT_DIR, "src", "out", "Lean", IS_WIN ? "chrome.exe" : "chrome");

export const DEFAULT_USER_DATA_DIR =
  process.env.EGO_USER_DATA_DIR ||
  path.join(
    process.env.LOCALAPPDATA || path.join(ROOT_DIR, ".ego-data"),
    "ChromiumAI-Ego",
    "User Data",
  );

function makeError(message, errorCode, Ctor = Error) {
  const err = new Ctor(message);
  err.error_code = errorCode;
  return err;
}

function tryConnectOnce(pipeName, timeoutMs = 1000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(pipeName);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error("Connect timeout"));
    }, timeoutMs);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function connectEgoPipe({
  pipeName = DEFAULT_PIPE_NAME,
  autoLaunch = true,
  chromeExe = DEFAULT_CHROME_EXE,
  userDataDir = DEFAULT_USER_DATA_DIR,
  launchTimeoutMs = 20000,
} = {}) {
  let socket = null;
  try {
    socket = await tryConnectOnce(pipeName, 800);
  } catch {
    if (!autoLaunch) {
      throw makeError(
        `Cannot connect to native Ego IPC pipe ${pipeName}. Is Chromium running?`,
        "EGO_BROWSER_UNAVAILABLE",
      );
    }
    if (!fs.existsSync(chromeExe)) {
      throw makeError(
        `Chromium binary not found at ${chromeExe}`,
        "EGO_BROWSER_UNAVAILABLE",
      );
    }
    fs.mkdirSync(userDataDir, { recursive: true });
    const child = spawn(
      chromeExe,
      [`--user-data-dir=${userDataDir}`, "--no-first-run"],
      {
        detached: true,
        stdio: "ignore",
        env: { ...process.env, EGO_BROWSER_PIPE_NAME: pipeName },
      },
    );
    child.unref();

    const deadline = Date.now() + launchTimeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      await sleep(300);
      try {
        socket = await tryConnectOnce(pipeName, 800);
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!socket) {
      throw makeError(
        `Timed out waiting for native Ego IPC pipe ${pipeName}: ${lastErr?.message || "no response"}`,
        "EGO_BROWSER_UNAVAILABLE",
      );
    }
  }

  let nextReqId = 1;
  let currentTaskSpaceId = null;
  let closed = false;
  let buffer = "";
  const pending = new Map();

  let onCDPMessageCb = null;
  let onSendCDPMessageErrorCb = null;

  socket.setEncoding("utf8");
  socket.on("data", (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.event === "cdpMessage") {
        if (typeof onCDPMessageCb === "function") {
          setImmediate(() => onCDPMessageCb?.(msg.payload));
        }
        continue;
      }
      if (msg.event === "cdpError") {
        if (typeof onSendCDPMessageErrorCb === "function") {
          setImmediate(() =>
            onSendCDPMessageErrorCb?.(msg.message, msg.error_code),
          );
        }
        continue;
      }
      if (typeof msg.reqId === "number") {
        const entry = pending.get(msg.reqId);
        if (!entry) continue;
        pending.delete(msg.reqId);
        if (msg.reject) {
          entry.reject(
            makeError(
              msg.reject.message || "Native Ego error",
              msg.reject.error_code || "EGO_OPERATION_FAILED",
            ),
          );
        } else {
          entry.resolve(msg.result);
        }
      }
    }
  });

  const failAllPending = (reason) => {
    closed = true;
    for (const [, entry] of pending) {
      entry.reject(makeError(reason, "EGO_TASK_HOST_DISCONNECTED"));
    }
    pending.clear();
  };

  socket.on("close", () => failAllPending("Ego native pipe closed"));
  socket.on("error", (err) =>
    failAllPending(`Ego native pipe error: ${err.message}`),
  );

  function call(method, params = {}, includeTaskSpace = true) {
    if (closed) {
      return Promise.reject(
        makeError("Ego native pipe is closed", "EGO_TASK_HOST_DISCONNECTED"),
      );
    }
    const reqId = nextReqId++;
    const packet = { reqId, method, params };
    if (includeTaskSpace && typeof currentTaskSpaceId === "number") {
      packet.taskSpaceId = currentTaskSpaceId;
    }
    return new Promise((resolve, reject) => {
      pending.set(reqId, { resolve, reject });
      socket.write(`${JSON.stringify(packet)}\n`);
    });
  }

  function expectNoArgs(args, name) {
    if (args.length > 0) {
      throw makeError(
        `${name}() takes no arguments`,
        "EGO_INVALID_ARGUMENT",
        TypeError,
      );
    }
  }

  const ego = {
    getBrowserVersion(...args) {
      expectNoArgs(args, "getBrowserVersion");
      return call("getBrowserVersion", {}, false);
    },

    useTaskSpace(...args) {
      if (args.length !== 1 || typeof args[0] !== "number" || !Number.isFinite(args[0])) {
        throw makeError(
          "useTaskSpace(id) requires a numeric id",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      currentTaskSpaceId = args[0];
      return currentTaskSpaceId;
    },

    listProfiles(...args) {
      expectNoArgs(args, "listProfiles");
      return call("listProfiles", {}, false);
    },

    listTaskSpaces(...args) {
      expectNoArgs(args, "listTaskSpaces");
      return call("listTaskSpaces", {}, false);
    },

    createTaskSpace(...args) {
      if (
        args.length < 1 ||
        args.length > 2 ||
        typeof args[0] !== "string" ||
        !args[0]
      ) {
        throw makeError(
          "createTaskSpace(name, profileId?) requires a non-empty string name",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      if (args.length === 2 && args[1] !== undefined && typeof args[1] !== "string") {
        throw makeError(
          "profileId must be a string",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      const params = { name: args[0] };
      if (typeof args[1] === "string") params.profileId = args[1];
      return call("createTaskSpace", params, false);
    },

    claimTaskSpace(...args) {
      if (args.length < 1 || args.length > 2 || typeof args[0] !== "number") {
        throw makeError(
          "claimTaskSpace(id, name?) requires a numeric id",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      if (args.length === 2 && args[1] !== undefined && typeof args[1] !== "string") {
        throw makeError(
          "name must be a string",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      const params = { id: args[0] };
      if (typeof args[1] === "string") params.name = args[1];
      return call("claimTaskSpace", params, false);
    },

    closeTaskSpace(...args) {
      expectNoArgs(args, "closeTaskSpace");
      return call("closeTaskSpace", {}, true);
    },

    completeTaskSpace(...args) {
      expectNoArgs(args, "completeTaskSpace");
      return call("completeTaskSpace", {}, true);
    },

    handOffTaskSpace(...args) {
      expectNoArgs(args, "handOffTaskSpace");
      return call("handOffTaskSpace", {}, true);
    },

    takeOverTaskSpace(...args) {
      expectNoArgs(args, "takeOverTaskSpace");
      return call("takeOverTaskSpace", {}, true);
    },

    setAgentTaskState(...args) {
      if (args.length !== 1 || typeof args[0] !== "string") {
        throw makeError(
          "setAgentTaskState(state) requires a string",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      return call("setAgentTaskState", { state: args[0] }, true);
    },

    createTab(...args) {
      if (args.length !== 1 || typeof args[0] !== "string") {
        throw makeError(
          "createTab(url) requires a string url",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      return call("createTab", { url: args[0] }, true);
    },

    listTabs(...args) {
      expectNoArgs(args, "listTabs");
      return call("listTabs", {}, true);
    },

    snapshot(options = {}) {
      if (options !== undefined && (typeof options !== "object" || options === null)) {
        throw makeError(
          "snapshot(options?) expects an object",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      return call("snapshot", options || {}, true);
    },

    animationHighlightMouseToPosition(...args) {
      if (
        args.length !== 2 ||
        typeof args[0] !== "number" ||
        typeof args[1] !== "number"
      ) {
        throw makeError(
          "animationHighlightMouseToPosition(x, y) requires two numbers",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      return call(
        "animationHighlightMouseToPosition",
        { x: args[0], y: args[1] },
        true,
      );
    },

    sendCDPMessage(...args) {
      if (args.length !== 1 || typeof args[0] !== "string") {
        throw makeError(
          "sendCDPMessage(message) requires a JSON string",
          "EGO_INVALID_ARGUMENT",
          TypeError,
        );
      }
      if (closed) {
        throw makeError(
          "CDP channel unavailable",
          "EGO_CDP_CHANNEL_UNAVAILABLE",
          TypeError,
        );
      }
      const packet = {
        reqId: 0,
        method: "sendCDPMessage",
        params: { message: args[0] },
      };
      if (typeof currentTaskSpaceId === "number") {
        packet.taskSpaceId = currentTaskSpaceId;
      }
      socket.write(`${JSON.stringify(packet)}\n`);
      return undefined;
    },

    get onCDPMessage() {
      return onCDPMessageCb;
    },
    set onCDPMessage(fn) {
      onCDPMessageCb = typeof fn === "function" ? fn : null;
    },

    get onSendCDPMessageError() {
      return onSendCDPMessageErrorCb;
    },
    set onSendCDPMessageError(fn) {
      onSendCDPMessageErrorCb = typeof fn === "function" ? fn : null;
    },
  };

  return {
    ego,
    close() {
      closed = true;
      onCDPMessageCb = null;
      onSendCDPMessageErrorCb = null;
      socket.end();
      socket.destroy();
    },
  };
}
