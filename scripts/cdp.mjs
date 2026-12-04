// Tiny Chrome DevTools Protocol driver for smoke-testing the running app.
// Usage: node scripts/cdp.mjs eval "<js>" | shot <file.png> | wait <ms>
const port = process.env.CDP_PORT ?? 9229;
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const i = ++id;
    pending.set(i, resolve);
    ws.send(JSON.stringify({ id: i, method, params }));
  });

const [cmd, arg, ...rest] = process.argv.slice(2);
const mouse = async (type, x, y, buttons = 0, mods = 0, clickCount = 1) =>
  send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, modifiers: mods, clickCount });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (cmd === "click") {
  const [x, y] = [+arg, +rest[0]];
  await mouse("mouseMoved", x, y);
  await mouse("mousePressed", x, y, 1);
  await mouse("mouseReleased", x, y, 0);
  await sleep(300);
} else if (cmd === "drag") {
  const [x1, y1, x2, y2] = [+arg, ...rest.map(Number)];
  await mouse("mouseMoved", x1, y1);
  await mouse("mousePressed", x1, y1, 1);
  for (let i = 1; i <= 12; i++) {
    await mouse("mouseMoved", x1 + ((x2 - x1) * i) / 12, y1 + ((y2 - y1) * i) / 12, 1);
    await sleep(25);
  }
  await mouse("mouseReleased", x2, y2, 0);
  await sleep(600);
} else if (cmd === "type") {
  await send("Input.insertText", { text: arg });
} else if (cmd === "key") {
  const [key, mods = "0"] = [arg, rest[0]];
  for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : { Enter: 13, Escape: 27, Delete: 46 }[key] ?? 0, modifiers: +mods, text: type === "rawKeyDown" && key.length === 1 && !+mods ? key : undefined });
  await sleep(300);
}
if (cmd === "eval") {
  const res = await send("Runtime.evaluate", { expression: arg, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(res.result?.result?.value ?? res.result?.exceptionDetails ?? res, null, 1));
} else if (cmd === "shot") {
  const res = await send("Page.captureScreenshot", { format: "png" });
  const fs = await import("node:fs");
  fs.writeFileSync(arg, Buffer.from(res.result.data, "base64"));
  console.log("saved", arg);
}
ws.close();
