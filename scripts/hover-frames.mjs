// Captures a burst of screenshots while moving the mouse onto a point, to spot hover flicker.
// Usage: node scripts/hover-frames.mjs <x> <y> <outPrefix>
import { writeFileSync } from "node:fs";
const [x, y, prefix] = process.argv.slice(2);
const targets = await (await fetch("http://127.0.0.1:9229/json")).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  pending.get(m.id)?.(m);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: +x - 200, y: +y });
await new Promise((r) => setTimeout(r, 400));
await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: +x, y: +y });
for (let i = 0; i < 8; i++) {
  const res = await send("Page.captureScreenshot", { format: "png", clip: { x: +x - 120, y: +y - 30, width: 240, height: 60, scale: 1 } });
  writeFileSync(`${prefix}-${i}.png`, Buffer.from(res.result.data, "base64"));
}
ws.close();
