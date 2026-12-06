import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { connectEgoPipe } from "./ego-pipe-host.mjs";

function makePipePath(dir) {
  if (process.platform === "win32") {
    return `\\\\.\\pipe\\ego-cli-test-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  }
  return path.join(dir, "ego-ipc.sock");
}

test("connectEgoPipe rejects immediately with EGO_BROWSER_UNAVAILABLE when autoLaunch=false and pipe missing", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ego-cli-miss-"));
  const pipeName = makePipePath(tmpDir);
  await assert.rejects(
    () => connectEgoPipe({ pipeName, autoLaunch: false }),
    (err) => err?.error_code === "EGO_BROWSER_UNAVAILABLE",
  );
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("connectEgoPipe handles taskSpaces, snapshot, CDP messaging, errors, and clean close", async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ego-cli-ok-"));
  const pipeName = makePipePath(tmpDir);
  const receivedPackets = [];

  const server = net.createServer((sock) => {
    sock.setEncoding("utf8");
    let buf = "";
    sock.on("data", (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf("\n")) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        receivedPackets.push(msg);

        if (msg.method === "getBrowserVersion") {
          sock.write(JSON.stringify({ reqId: msg.reqId, result: { product: "Chrome/159.0.8154.13" } }) + "\n");
        } else if (msg.method === "createTaskSpace") {
          sock.write(JSON.stringify({ reqId: msg.reqId, result: { taskSpaceId: 12, name: msg.params.name } }) + "\n");
        } else if (msg.method === "snapshot") {
          sock.write(JSON.stringify({ reqId: msg.reqId, result: { taskSpaceId: msg.taskSpaceId, nodes: [{ role: "document", name: "Example" }] } }) + "\n");
        } else if (msg.method === "closeTaskSpace") {
          sock.write(JSON.stringify({ reqId: msg.reqId, reject: { message: "TaskSpace locked", error_code: "EGO_LOCKED" } }) + "\n");
        } else if (msg.method === "sendCDPMessage") {
          const cdpReq = JSON.parse(msg.params.message);
          sock.write(JSON.stringify({ event: "cdpMessage", payload: JSON.stringify({ id: cdpReq.id, result: { frameId: "F1" } }) }) + "\n");
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(pipeName, resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const conn = await connectEgoPipe({ pipeName, autoLaunch: false });
  const { ego } = conn;

  const ver = await ego.getBrowserVersion();
  assert.equal(ver.product, "Chrome/159.0.8154.13");

  const space = await ego.createTaskSpace("demo-space");
  assert.equal(space.taskSpaceId, 12);
  assert.equal(ego.useTaskSpace(12), 12);

  const snap = await ego.snapshot({ interestingOnly: true });
  assert.equal(snap.taskSpaceId, 12);
  assert.equal(snap.nodes[0].name, "Example");

  await assert.rejects(
    () => ego.closeTaskSpace(),
    (err) => err?.error_code === "EGO_LOCKED" && /TaskSpace locked/.test(err.message),
  );

  const cdpPromise = new Promise((resolve) => {
    ego.onCDPMessage = (rawPayload) => resolve(JSON.parse(rawPayload));
  });
  ego.sendCDPMessage(JSON.stringify({ id: 99, method: "Page.navigate", params: { url: "https://example.com" } }));
  const cdpResp = await cdpPromise;
  assert.deepEqual(cdpResp, { id: 99, result: { frameId: "F1" } });

  const cdpPacket = receivedPackets.find((p) => p.method === "sendCDPMessage");
  assert.equal(cdpPacket.taskSpaceId, 12);

  conn.close();
  assert.throws(() => ego.sendCDPMessage("{}"), (err) => err?.error_code === "EGO_CDP_CHANNEL_UNAVAILABLE");
});
