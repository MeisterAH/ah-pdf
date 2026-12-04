// Records compositor frames (Page.startScreencast) while hovering a point; prints mean brightness per frame.
// Usage: node scripts/hover-cast.mjs <x> <y> <outDir>
import { writeFileSync, mkdirSync } from "node:fs";
const [x, y, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const targets = await (await fetch("http://127.0.0.1:9229/json")).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
let n = 0;
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.method === "Page.screencastFrame") {
    writeFileSync(`${out}/c-${String(n++).padStart(3, "0")}.jpg`, Buffer.from(m.params.data, "base64"));
    ws.send(JSON.stringify({ id: ++id, method: "Page.screencastFrameAck", params: { sessionId: m.params.sessionId } }));
  }
  pending.get(m.id)?.(m);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: +x - 250, y: +y });
await sleep(300);
await send("Page.startScreencast", { format: "jpeg", quality: 90, everyNthFrame: 1 });
await sleep(300);
for (let i = 0; i < 4; i++) {
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: +x, y: +y });
  await sleep(400);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: +x - 250, y: +y });
  await sleep(400);
}
await send("Page.stopScreencast");
ws.close();
console.log("frames", n);
